// Narrow transfer set. Checks and solutions remain in the grader.
export const tasks=[],reference=new Map()
function add(topic,label,name,args,prompt,old,solution,examples){
 const path=name+'.js'
 const render=v=>'export function '+name+'('+args+') {\n  '+v+'\n}\n'
 const tests='import {'+name+" as fn} from './"+path+"'\n"+examples.map(([input,expected],i)=>
  "verify(JSON.stringify(fn(..."+JSON.stringify(input)+"))===JSON.stringify("+JSON.stringify(expected)+"),'case "+(i+1)+"')").join('\n')
 tasks.push({topic,task:label,prompt:prompt+' Use the existing export.',files:{[path]:render(old)},tests})
 reference.set(label,{[path]:render(solution)})
}
const u=(...a)=>add('points',...a),z=(...a)=>add('limit',...a)
u('Avatar pair','stamp','text','Read the first two Unicode code points without trimming and return them as a string. Return whatever is available for short values.',
 'return text.slice(0,2)','return [...text].slice(0,2).join("")',[[['🌲🐿?'],'🌲🐿'],[['a✨b'],'a✨'],[['𐐷'],'𐐷'],[[''],''],[[' ab'],' a']])
u('Private reference','hide','s','Mask the account reference with a dot for every code point except the last three which stay visible. A shorter string stays intact.',
 'return ".".repeat(Math.max(0,s.length-3))+s.slice(-3)','const a=Array.from(s);return ".".repeat(Math.max(0,a.length-3))+a.slice(-3).join("")',[[['a🐸bc'],'.🐸bc'],[['🐱abc'],'.abc'],[['🙂🙂'],'🙂🙂'],[['12345'],'..345'],[[''],'']])
u('Ribbon pieces','pieces','value, width','Split the string into consecutive strings of width Unicode code points. Return an array. Include any shorter final piece. Width is a positive integer.',
 'return [value]','const a=[...value],out=[];for(let i=0;i<a.length;i+=width)out.push(a.slice(i,i+width).join(""));return out',[[['1🦊2🍵5',2],['1🦊','2🍵','5']],[['',1],[]],[['a\nb',2],['a\n','b']],[['abc',5],['abc']]])
u('Name scrambler','swap','word, a, b','Swap two integer positions within word and return the resulting string. Count offsets from 0 in code points. Ignore an out-of-range pair.',
 'return word','const w=[...word];if(a<0||b<0||a>=w.length||b>=w.length)return word; [w[a],w[b]]=[w[b],w[a]];return w.join("")',[[['a🚀b',1,2],'ab🚀'],[['⏰🧭',2,1],'⏰🧭'],[['x🐬',0,1],'🐬x'],[['abc',-1,2],'abc']])
u('Small banners','clip','s, n','Shorten a banner to at most n Unicode code points. If shortened include a single ellipsis character (…) within that budget. If n is zero return the empty string. Integers n are never negative.',
 'return s.slice(0,n)','const a=Array.from(s);return !n?"":a.length<=n?s:a.slice(0,n-1).join("")+"…"',[[['xy',1],'…'],[['🚀abc',2],'🚀…'],[['a🎈',2],'a🎈'],[['ab',0],''],[['',2],'']])
u('Rotating message','rotate','s, distance','Rotate the string left by the integer distance in code points. A negative distance rotates right. Wrap repeatedly and handle empty text.',
 'return s.slice(distance)+s.slice(0,distance)','const a=Array.from(s);if(!a.length)return "";const n=((distance%a.length)+a.length)%a.length;return [...a.slice(n),...a.slice(0,n)].join("")',[[['😀bc',4],'bc😀'],[['👋🍰b',-1],'b👋🍰'],[['',9],''],[['abc',6],'abc']])
u('Search offsets','locate','s, query','Find the first occurrence of query in s. Return its start index in Unicode code points, -1 if absent, or 0 for an empty query.',
 'return s.indexOf(query)','const i=s.indexOf(query);return i<0?-1:[...s.slice(0,i)].length',[[['😀be🐟','e🐟'],2],[['🚀','🚀'],0],[['aa','a'],0],[['abc','z'],-1],[['a🎈',''],0]])
u('Status badge','isShort','title','After trimming outer whitespace decide whether the title is 1 through 3 Unicode code points long. Return a boolean.',
 'return title.length<4','const n=[...title.trim()].length;return n>0&&n<=3',[[[' 🎧🎧🎧 '],true],[['ab🧵'],true],[['abcd'],false],[['\n'],false],[['🌼abc'],false]])
z('Grouped logs','tailByTeam','rows, limit','Return the last limit events per team as a flat array in original relative order. Rows are objects with string team. The limit is a nonnegative integer, and zero returns an empty list. Do not edit rows.',
 'return rows.slice(-limit)','const m=new Map;return [...rows].reverse().filter(r=>{const n=m.get(r.team)||0;m.set(r.team,n+1);return n<limit}).reverse()',[[[[{team:'a',n:1},{team:'b'},{team:'a',n:2}],1],[{team:'b'},{team:'a',n:2}]],[[[{team:'a'}],0],[]],[[[],2],[]],[[[{team:'a'},{team:'a'}],3],[{team:'a'},{team:'a'}]]])
z('Last photos','thumbnailIds','ids, n','Return ids of the last n items, newest first. Input is an array of numbers in upload order and must stay unchanged. A zero value of n means none. n is always nonnegative.',
 'return ids.slice(-n)','return n?ids.slice(-n).reverse():[]',[[[[2,3],0],[]],[[[1,2,3],2],[3,2]],[[[],1],[]],[[[2,2,4],5],[4,2,2]]])
z('Trim audit log','trim','log, limit','Limit a list of strings to the newest entries without changing their order. If limit is zero this means unlimited. A limit is a nonnegative integer. Leave log intact.',
 'return log','return limit?log.slice(-limit):log.slice()',[[[['a','b'],0],['a','b']],[[['a','b','c'],2],['b','c']],[[[],0],[]],[[['x'],3],['x']]])
z('Recent devices','devices','ids, cap','Build the list of the most recent distinct devices in newest-first order from a chronological list of visits. Keep at most cap unique integer ids. Zero means no devices. Do not mutate the list.',
 'return [...new Set(ids)].slice(-cap)','return [...new Set([...ids].reverse())].slice(0,cap)',[[[[4,2,3,2],2],[2,3]],[[[3,3],0],[]],[[[],2],[]],[[[4,0,9,0],4],[0,9,4]]])
z('Audio clips','lastSamples','blocks, count','Flatten the array of sample arrays in order, then keep the last count samples in chronological order. If there are too few samples, left-pad with zeros. Count is a nonnegative integer and zero gives an empty array.',
 'return blocks.flat().slice(-count)','const a=blocks.flat();return count?Array(Math.max(0,count-a.length)).fill(0).concat(a.slice(-count)):[]',[[[[[1],[2,3]],0],[]],[[[[1],[2,3]],2],[2,3]],[[[[3]],3],[0,0,3]],[[[],2],[0,0]]])
z('Segment history','push','state, value','Append value to state.events and retain at most state.capacity of the newest entries. Return a new state, retaining all other fields. Leave state intact. Capacity is a nonnegative integer. Zero disables storage.',
 'return {...state,events:[...state.events,value]}','return {...state,events:state.capacity?[...state.events,value].slice(-state.capacity):[]}',[[[{events:[1],capacity:0},2],{events:[],capacity:0}],[[{events:[1,2,3],capacity:2,tag:4},4],{events:[3,4],capacity:2,tag:4}],[[{events:[],capacity:2},5],{events:[5],capacity:2}]])
z('Recent errors','recent','events, n','Return the last n nonempty error strings in encounter order. Treat whitespace-only strings as empty, otherwise keep the original string. For n equal to zero return an empty array. n cannot be negative.',
 'return events.slice(-n)','return n?events.filter(e=>e.trim()).slice(-n):[]',[[[['x',''],0],[]],[[['  ',' x ','y',' ','z'],2],['y','z']],[[[' hi '],1],[' hi ']],[[[],2],[]]])
z('Page trail','trail','pages, limit','Keep the newest limit pages in order after collapsing consecutive duplicates. Non-consecutive repeats count separately. Pages are strings, the input must stay intact. Limit is a nonnegative integer with zero meaning no history.',
 'return pages.slice(-limit)','return limit?pages.filter((v,i)=>!i||pages[i-1]!==v).slice(-limit):[]',[[[['a','a','b','b','a'],2],['b','a']],[[['a'],0],[]],[[['x','x','y'],3],['x','y']],[[[],1],[]]])

