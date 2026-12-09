// QuestionFlow queue proof of concept. No network, scraping, or node capture.
// A caller must supply an authorized adapter. Mock tests do not contact ChatGPT.
// Pause/stop prevents the next question; it does not cancel an in-flight request.
// State is in memory; persistence and app wiring are deliberately out of scope.
export function createQueue(questions) {
  const ids = new Set();
  const items = questions.map(q => {
    if (typeof q.id !== "string" || !q.id.trim() || ids.has(q.id) || typeof q.text !== "string" || !q.text.trim()) throw new Error("Each question needs a unique id and nonempty text");
    ids.add(q.id);
    return {id:q.id,text:q.text,status:"pending",attempts:0};
  });
  let busy = false, paused = false, stopped = false;
  const snapshot = () => ({busy,paused,stopped,items:items.map(q=>({...q}))});
  return {
    snapshot,
    pause(){paused=true;},
    stop(){stopped=true;paused=true;},
    resume(){if(stopped) throw new Error("Stopped queue cannot be resumed");paused=false;},
    retry(id){
      if(busy) throw new Error("Wait for the current request");
      const q=items.find(x=>x.id===id);
      if(!q || q.status!=="failed") throw new Error("Only a failed question can be retried");
      q.status="pending";delete q.error;
    },
    async run(adapter){
      if(busy || paused || stopped) return snapshot();
      if(typeof adapter !== "function") throw new Error("An authorized answer adapter is required");
      busy=true;
      try {
        for(const q of items){
          if(paused || stopped) break;
          if(q.status==="completed") continue;
          if(q.status==="failed"){paused=true;break;}
          q.status="processing";q.attempts++;
          try{
            const result=await adapter({id:q.id,text:q.text,attempt:q.attempts});
            if(!result || result.completed!==true) throw new Error("Answer completion not confirmed");
            q.status="completed";
          }catch(error){
            q.status="failed";q.error=error instanceof Error?error.message:String(error);
            paused=true;break;
          }
        }
      } finally {busy=false;}
      return snapshot();
    }
  };
}
export async function selfTest(){
  const check=(ok,msg)=>{if(!ok)throw new Error(msg);};
  const q=createQueue([{id:"a",text:"Define cloud computing."},{id:"b",text:"Explain SaaS."},{id:"c",text:"Compare deployment models."}]);
  const seen=[];
  const mock=async item=>{seen.push(item.id);if(item.id==="b"&&item.attempt===1)throw new Error("simulated provider failure");return {completed:true};};
  await q.run(mock);
  check(seen.join(",")==="a,b","failure must halt sequence");
  check(q.snapshot().items.map(i=>i.status).join(",")==="completed,failed,pending","failure states");
  q.retry("b");q.resume();await q.run(mock);
  check(seen.join(",")==="a,b,b,c","retry order");
  check(q.snapshot().items.every(i=>i.status==="completed"),"all completed");
  await q.run(mock);check(seen.length===4,"completed questions must not resend");
  const p=createQueue([{id:"a",text:"a"},{id:"b",text:"b"}]);
  let calls=0;let release;const gate=new Promise(r=>{release=r;});
  const first=p.run(async()=>{calls++;await gate;return {completed:true};});
  await p.run(async()=>{calls++;return {completed:true};});
  p.pause();release();await first;
  check(calls===1 && p.snapshot().items[1].status==="pending","single flight and pause");
  p.resume();await p.run(async()=>({completed:true}));
  check(p.snapshot().items[1].status==="completed","resume");
  const s=createQueue([{id:"a",text:"a"},{id:"b",text:"b"}]);
  await s.run(async()=>{s.stop();return {completed:true};});
  check(s.snapshot().stopped && s.snapshot().items[1].status==="pending","stop");
  const u=createQueue([{id:"a",text:"a"}]);await u.run(async()=>({completed:false}));
  check(u.snapshot().items[0].status==="failed","unconfirmed completion must not advance");
  return "PASS: ordered execution, failure halt, explicit retry, no duplicate completion, concurrent run guard, pause/resume, stop, unconfirmed completion.";
}
if (typeof process !== "undefined" && process.argv.includes("--self-test")) {
  console.log(await selfTest());
}
