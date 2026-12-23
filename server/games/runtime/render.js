// The same triangles feed a WebGL depth buffer or the portable CPU path.
// Coordinates are in metres, with positive Z pointing into the scene.
import {addActors} from './actors.js'
import {backdrop,palette} from './sky.js'
const {cos,sin,abs,min,max,PI,hypot}=Math
const TAU=2*PI,near=.09,far=210
const clamp=(x,low=0,high=1)=>max(low,min(high,x))
const unit=(x,y,z)=>{const l=hypot(x,y,z)||1;return [x/l,y/l,z/l]}
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a]
const dot=([x,y,z],a,b,c)=>x*a+y*b+z*c
const colors=new Map()
function rgb(s){
  if(!colors.has(s)){
    const c=parseInt(s.slice(1),16)
    colors.set(s,[c>>16,(c>>8)&255,c&255])
  }
  return colors.get(s)
}
function shape(points,faces){
  const triangles=[]
  for(const [a,b,c,d] of faces){
    const u=points[a],v=points[b],w=points[c]
    const normal=unit(...cross(v.map((x,i)=>x-u[i]),w.map((x,i)=>x-u[i])))
    if(dot(normal,...u)<0)for(let i=0;i<3;i++)normal[i]*=-1
    triangles.push([a,b,c,...normal])
    if(d!=null)triangles.push([a,c,d,...normal])
  }
  return {points,faces:triangles,out:new Float64Array(points.length*3)}
}
const cube=shape(Array.from({length:8},(_,i)=>[(i&1)-.5,((i>>1)&1)-.5,(i>>2)-.5]),
  [[0,2,3,1],[4,6,7,5],[0,2,6,4],[1,3,7,5],[0,1,5,4],[2,3,7,6]])
const profiles=new Map()
function lathe(n,rows){
  const key=n+'|'+rows
  if(profiles.has(key))return profiles.get(key)
  const pts=[],faces=[]
  for(const [r,y] of rows){
    const o=pts.length
    for(let i=0;i<n;i++){
      const angle=TAU*i/n
      pts.push([r*cos(angle),y,r*sin(angle)])
      if(!o)continue
      const a=o+i,b=o+(i+1)%n
      if(r===0)faces.push([a-n,b-n,a])
      else if(pts[a-n][0]===0&&pts[a-n][2]===0)faces.push([a-n,b,a])
      else faces.push([a-n,b-n,b,a])
    }
  }
  const mesh=shape(pts,faces)
  if(profiles.size<160)profiles.set(key,mesh)
  return mesh
}
const round=lathe(8,[[0,-1],[.8,-.6],[1,0],[.8,.6],[0,1]])
const crystal=lathe(5,[[0,-.7],[.42,.14],[.28,.45],[0,.65]])
const disk=lathe(12,[[0,0],[1,.025],[0,.05]])

function pipeline(canvas){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'})
  if(!gl)return raster(canvas)
  const program=gl.createProgram()
  function shader(type,source){
    const s=gl.createShader(type)
    gl.shaderSource(s,'#version 300 es\n'+source)
    gl.compileShader(s)
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
    gl.attachShader(program,s)
    gl.deleteShader(s)
  }
  shader(gl.VERTEX_SHADER,`layout(location=0) in vec3 point;
    layout(location=1) in vec3 color;
    uniform vec4 lens;
    out vec3 tint;
    void main(){gl_Position=vec4(point.xy*lens.xy,lens.z*point.z+lens.w,point.z);tint=color/255.;}`)
  shader(gl.FRAGMENT_SHADER,`precision mediump float;
    in vec3 tint; out vec4 pixel;
    void main(){pixel=vec4(tint,1.);}`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('The 3D renderer could not start.')
  gl.useProgram(program)
  const lens=gl.getUniformLocation(program,'lens')
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
  for(let i=0;i<2;i++){
    gl.enableVertexAttribArray(i)
    gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,i*12)
  }
  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  return {
    scale:()=>min(1.75,devicePixelRatio||1,1750/max(1,canvas.clientWidth)),
    draw(data,end,f){
      const {width:w,height:h}=canvas
      gl.viewport(0,0,w,h)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniform4f(lens,2*f/w,2*f/h,(far+near)/(far-near),-2*near*far/(far-near))
      gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,end),gl.STREAM_DRAW)
      gl.drawArrays(gl.TRIANGLES,0,end/6)
      if(gl.isContextLost())throw Error('The graphics device was disconnected.')
    }
  }
}

function raster(canvas){
  const ctx=canvas.getContext('2d')
  let picture,depth,pixels
  // Edge functions interpolate inverse depth so a gently inclined track
  // correctly hides and reveals moving cars, even across a camera cut.
  function fill(w,h,ax,ay,z0,bx,by,z1,cx,cy,z2,color){
    const x0=max(0,Math.ceil(min(ax,bx,cx))),x1=min(w-1,Math.floor(max(ax,bx,cx)))
    const y0=max(0,Math.ceil(min(ay,by,cy))),y1=min(h-1,Math.floor(max(ay,by,cy)))
    if(x1<x0||y1<y0)return
    const a=by-cy,b=cx-bx,c=cy-ay,d=ax-cx,den=a*d-b*c
    if(abs(den)<1e-8)return
    const du=a/den,dv=c/den,uy=b/den,vy=d/den
    let rowU=(a*(x0-cx)+b*(y0-cy))/den,rowV=(c*(x0-cx)+d*(y0-cy))/den
    const dz0=z0-z2,dz1=z1-z2
    for(let y=y0;y<=y1;y++,rowU+=uy,rowV+=vy){
      let u=rowU,v=rowV,i=y*w+x0
      for(let x=x0;x<=x1;x++,i++,u+=du,v+=dv){
        if(u<-.00001||v<-.00001||u+v>1.00001)continue
        const z=z2+u*dz0+v*dz1
        if(z<depth[i])continue
        depth[i]=z;pixels[i]=color
      }
    }
  }
  return {
    scale:()=>min(1,760/max(1,canvas.clientWidth),550/max(1,canvas.clientHeight)),
    draw(data,end,f){
      const {width:w,height:h}=canvas
      if(!picture||w!==picture.width||h!==picture.height){
        picture=ctx.createImageData(w,h)
        pixels=new Uint32Array(picture.data.buffer)
        depth=new Float32Array(w*h)
      }
      pixels.fill(0);depth.fill(0)
      for(let i=0;i<end;i+=18){
        const color=0xff000000|(data[i+5]<<16)|(data[i+4]<<8)|(data[i+3]|0)
        let z0=1/data[i+2],z1=1/data[i+8],z2=1/data[i+14]
        if(data[i+2]>=near&&data[i+8]>=near&&data[i+14]>=near){
          fill(w,h,w/2+data[i]*f*z0,h/2-data[i+1]*f*z0,z0,
            w/2+data[i+6]*f*z1,h/2-data[i+7]*f*z1,z1,w/2+data[i+12]*f*z2,h/2-data[i+13]*f*z2,z2,color)
        }else{
          const poly=[]
          for(let j=0;j<3;j++){
            const a=i+6*j,b=i+6*((j+1)%3),az=data[a+2],bz=data[b+2]
            if(az>=near)poly.push([w/2+data[a]*f/az,h/2-data[a+1]*f/az,1/az])
            if((az>=near)!==(bz>=near)){
              const q=(near-az)/(bz-az)
              poly.push([w/2+(data[a]+q*(data[b]-data[a]))*f/near,h/2-(data[a+1]+q*(data[b+1]-data[a+1]))*f/near,1/near])
            }
          }
          for(let j=2;j<poly.length;j++)fill(w,h,...poly[0],...poly[j-1],...poly[j],color)
        }
      }
      ctx.putImageData(picture,0,0)
    }
  }
}
export function renderer(canvas,spec,software=false){
  const pipe=software?raster(canvas):pipeline(canvas)
  const p=palette(spec.theme)
  const haze=rgb(p.haze)
  const sky=backdrop(canvas,spec,p)
  const d={p,t:0}
  const vertices=new Float32Array(18*48000)
  let used=0,eye,right,up,forward,sx,sy
  function vertex(out,i,r,g,b){
    vertices[used++]=out[i++];vertices[used++]=out[i++];vertices[used++]=out[i]
    vertices[used++]=r;vertices[used++]=g;vertices[used++]=b
  }
  function draw(model,x,y,z,w,h,depth,tint,yaw=0,pitch=0,roll=0,flat=false){
    const dx=x-eye[0],dy=y-eye[1],dz=z-eye[2]
    const radius=abs(w)+abs(h)+abs(depth),distance=dot(forward,dx,dy,dz)
    if(distance+radius<near||distance-radius>far)return
    const px=dot(right,dx,dy,dz),py=dot(up,dx,dy,dz)
    if(abs(px)>sx*distance+radius*(1+sx)||abs(py)>sy*distance+radius*(1+sy))return
    const color=rgb(tint)
    const a=cos(yaw),b=sin(yaw),c=cos(pitch),e=sin(pitch),f=cos(roll),g=sin(roll)
    const xx=a*f+b*e*g,xy=c*g,xz=-b*f+a*e*g
    const yx=-a*g+b*e*f,yy=c*f,yz=b*g+a*e*f
    const zx=b*c,zy=-e,zz=a*c
    const {points,out,faces}=model
    let j=0
    for(const pos of points){
      const vx=pos[0]*w,vy=pos[1]*h,vz=pos[2]*depth
      const rx=xx*vx+yx*vy+zx*vz,ry=xy*vx+yy*vy+zy*vz,rz=xz*vx+yz*vy+zz*vz
      out[j++]=px+dot(right,rx,ry,rz)
      out[j++]=py+dot(up,rx,ry,rz)
      out[j++]=distance+dot(forward,rx,ry,rz)
    }
    const fog=clamp((distance-10)/95,0,.98)
    const mist=fog*fog*(3-2*fog)
    for(const face of faces){
      const i=face[0]*3,j=face[1]*3,k=face[2]*3
      if(max(out[i+2],out[j+2],out[k+2])<=near)continue
      const vx=face[3]/(w||.001),vy=face[4]/(h||.001),vz=face[5]/(depth||.001)
      const nx=xx*vx+yx*vy+zx*vz,ny=xy*vx+yy*vy+zy*vz,nz=xz*vx+yz*vy+zz*vz
      const rr=dot(right,nx,ny,nz),ru=dot(up,nx,ny,nz),rf=dot(forward,nx,ny,nz)
      if(!flat&&rr*out[i]+ru*out[i+1]+rf*out[i+2]>.0001)continue
      const il=1/(Math.sqrt(nx*nx+ny*ny+nz*nz)||1)
      const key=max(0,(-.57*nx+.78*ny-.26*nz)*il)
      const light=flat?.94:.71+.13*ny*il+.35*key
      const blue=flat?0:14*(1-key)
      const r=clamp(color[0]*light+key*8,0,255)*(1-mist)+haze[0]*mist
      const gr=clamp(color[1]*light+3,0,255)*(1-mist)+haze[1]*mist
      const bl=clamp(color[2]*light+blue,0,255)*(1-mist)+haze[2]*mist
      if(used+18>vertices.length)throw Error('Scene exceeds the triangle budget.')
      vertex(out,i,r,gr,bl);vertex(out,j,r,gr,bl);vertex(out,k,r,gr,bl)
    }
  }
  d.box=(...args)=>draw(cube,...args)
  d.ball=(...args)=>draw(round,...args)
  d.gem=(x,y,z,size,color,yaw)=>draw(crystal,x,y,z,size,size,size,color,yaw)
  d.shadow=(x,y,z,rx,rz)=>draw(disk,x,y+.012,z,rx,.12,rz,p.dark,0,0,0,true)
  d.tube=(x,y,z,bottom,top,height,sides,color,yaw,pitch,roll)=>{
    const r=max(bottom,top,.001)
    const rows=[[0,-.5]]
    if(bottom>0)rows.push([bottom/r,-.5])
    if(top>0)rows.push([top/r,.5])
    rows.push([0,.5])
    draw(lathe(clamp(sides|0,3,12),rows),x,y,z,r,height,r,color,yaw,pitch,roll)
  }
  d.ring=(x,y,z,r,t,color,yaw=0)=>{
    for(let i=0;i<20;i++){
      const a=i*TAU/20,b=r*cos(a)
      draw(cube,x+b*cos(yaw),y+sin(a)*r,z-b*sin(yaw),t,r*.344+t*.12,t,color,yaw,0,a)
    }
  }
  addActors(d,spec)
  return function render(mode,state,clock){
    const scale=pipe.scale()
    const w=max(1,Math.round(canvas.clientWidth*scale)),h=max(1,Math.round(canvas.clientHeight*scale))
    if(w!==canvas.width||h!==canvas.height){canvas.width=w;canvas.height=h}
    const view=mode.view(state)
    eye=view.eye
    forward=unit(...view.look.map((v,i)=>v-eye[i]))
    right=unit(...cross([0,1,0],forward))
    if(hypot(...right)<.5)right=[1,0,0]
    up=cross(forward,right)
    const focal=min(h,w*1.35)*.5/Math.tan(view.fov*PI/360)
    sx=w*.5/focal;sy=h*.5/focal
    used=0;d.t=clock
    sky(clock,w,h,forward,focal)
    mode.paint(state,d)
    if(!used)throw Error('Nothing to draw.')
    pipe.draw(vertices,used,focal)
    return used/18
  }
}

