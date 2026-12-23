// Colour scripts are kept together so one change re-lights an entire world.
const palettes={
  grove:'70ad79 a7d77e f2c783 769588 36585c fff3bd f87940 43bac2 377c6d 866453 499cd9 f4e7b6 fff4ca f45659 ffca47',
  dunes:'cf845c efad63 ffe192 ae5d55 68394b fff0cd 26cfd7 2f9fa9 408671 b5543e e08170 ffdda0 fff2b6 e83853 ffd342',
  frost:'96bed7 bde2eb f9f9ee 7192b1 34496c e7fdff ff7250 568dc4 347185 554559 527cc5 ffe3cd fff2d2 f35071 ffc04e',
  neon:'313760 48487d 505988 60568a 1b183c fbd6ff 20ecd9 156295 9a5cd2 493c86 20124c b15bb7 ffa188 ff396e ffca48',
  coast:'86cb88 a5e481 f9d49b ae8069 385575 fff1cf ea6067 13bdc6 39896d 95584b 278ddb c9f2f1 ffffdb f24764 ffd544',
  lunar:'747694 a8a4c5 dbcfbe 75738f 312d52 f1e5f4 66e0f0 544493 984f83 6d4965 131439 75679d c7deff fd5d78 ffd76c'
}
const names='ground grass path rock dark light trim water leaf bark sky haze sun danger gold'.split(' ')
export function palette(name){
  const values=(palettes[name]||palettes.grove).split(' ')
  return Object.fromEntries(names.map((k,i)=>[k,'#'+values[i]]))
}
export function backdrop(canvas,spec,p){
  const bg=document.createElement('canvas'),fx=document.createElement('canvas')
  const night=['lunar','neon'].includes(spec.theme)
  const weather=spec.weather!=='clear'
  const rnd=v=>{const a=Math.sin(v*71.381+spec.seed%12347)*41381.34;return a-Math.floor(a)}
  for(const el of [bg,fx])el.style.cssText='position:fixed;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.before(bg)
  if(weather)canvas.after(fx)
  const sky=bg.getContext('2d',{alpha:false}),mist=weather&&fx.getContext('2d')
  let previous
  return (t,w,h,f,focal)=>{
    const horizon=Math.min(h*1.35,Math.max(-h,h/2+f[1]*focal/Math.max(.1,Math.hypot(f[0],f[2]))))
    const turn=Math.atan2(f[0],f[2]),offset=turn*focal
    const key=[w,h,Math.round(horizon),Math.round(offset),Math.round(t*10)].join()
    if(previous===key)return
    previous=key
    if(bg.width!==w||bg.height!==h){bg.width=fx.width=w;bg.height=fx.height=h}
    const line=Math.max(h*.18,horizon)
    const grad=sky.createLinearGradient(0,0,0,line)
    grad.addColorStop(0,p.sky);grad.addColorStop(1,p.haze)
    sky.fillStyle=grad;sky.fillRect(0,0,w,h)
    const angle=(a)=>((a-turn+Math.PI*5)%(Math.PI*2))-Math.PI
    const sunX=w/2+Math.tan(angle(.38))*focal,sunY=line-h*.135
    const r=Math.min(w,h)*.068
    if(night){
      sky.fillStyle='#fffbec'
      for(let i=0;i<122;i++){
        const s=rnd(i)*1.6,x=(rnd(i+200)*w-offset%w+w)%w
        sky.fillRect(x,rnd(i+120)*line,s,s)
      }
    }
    if(Math.abs(angle(.38))<1.38){
      const glow=sky.createRadialGradient(sunX,sunY,0,sunX,sunY,r*4)
      glow.addColorStop(0,p.sun+'d0');glow.addColorStop(1,p.sun+'00')
      sky.fillStyle=glow;sky.fillRect(0,0,w,h)
      sky.fillStyle=p.sun;sky.beginPath();sky.arc(sunX,sunY,r,0,Math.PI*2);sky.fill()
      if(spec.theme==='lunar'){
        sky.strokeStyle='#eee2ff8a';sky.lineWidth=r*.16;sky.beginPath()
        sky.ellipse(sunX,sunY,2.1*r,.28*r,-.34,0,Math.PI*2);sky.stroke()
      }
    }
    if(!night){
      sky.fillStyle='#fffbea5a'
      for(let i=0;i<15;i++){
        const x=(rnd(i+12)*w*1.4-offset%(1.4*w)+1.4*w+t*(1+i%3))%(1.4*w)-.2*w,y=line*(.11+.69*rnd(i+63))
        sky.beginPath();sky.ellipse(x,y,(.045+.07*rnd(i))*w,h*.006,0,0,Math.PI*2);sky.fill()
      }
    }
    for(let i=0;i<3;i++){
      sky.fillStyle=[p.rock+'55',p.dark+'42',p.dark+'4b'][i]
      const space=h*(.12-.018*i)
      const u=offset/space,base=Math.floor(u)
      sky.beginPath();sky.moveTo(-2,h)
      for(let x=-2;x<=w/space+3;x++){
        const left=(x+base-u)*space,top=horizon-h*(.095+(.22-i*.05)*rnd(x+base+i*73)-.084*i)
        if(spec.theme==='neon'){sky.lineTo(left,top);sky.lineTo(left+space,top)}
        else sky.lineTo(left,top)
      }
      sky.lineTo(w+1,h);sky.closePath();sky.fill()
    }
    if(weather){
      mist.clearRect(0,0,w,h)
      const snow=spec.weather==='snow'
      mist.fillStyle=snow?'#ffffffaf':'#caecfd65'
      for(let i=0;i<120;i++){
        const x=(w*(rnd(i+619)+1)+Math.sin(i+2*t)*9+offset%w)%w
        const y=(rnd(i+352)+t*(.45+rnd(i))*(snow?.17:1.55))%1*h
        mist.fillRect(x,y,snow?2:1,snow?2:10)
      }
    }
  }
}

