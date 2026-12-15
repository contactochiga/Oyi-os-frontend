// One freshness gate per mounted data consumer. Never use this for writes or authorization decisions.
export function createResumeRevalidation(run:()=>void|Promise<void>, staleMs:number, eligible:()=>boolean=()=>true, now:()=>number=Date.now, initiallyFresh=false) {
  let lastStarted=initiallyFresh?now():-Infinity, inFlight=false, disposed=false;
  return {
    async refresh(force=false) {
      if(disposed||inFlight||!eligible()||(!force&&now()-lastStarted<staleMs))return;
      lastStarted=now();inFlight=true;
      try{await run();}finally{inFlight=false;}
    },
    dispose(){disposed=true;},
  };
}
export function subscribeConsumerResume(callback:()=>void) {
  const visible=()=>{if(document.visibilityState==="visible"&&navigator.onLine!==false)callback();};
  window.addEventListener("focus",visible);
  window.addEventListener("online",visible);
  document.addEventListener("visibilitychange",visible);
  return()=>{window.removeEventListener("focus",visible);window.removeEventListener("online",visible);document.removeEventListener("visibilitychange",visible);};
}
