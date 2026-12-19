let audioContext;

export async function playFocusChime(kind='focus'){
  try{
    const Context=globalThis.AudioContext||globalThis.webkitAudioContext;
    if(!Context)return;
    audioContext??=new Context();
    if(audioContext.state==='suspended')await audioContext.resume();
    if(audioContext.state!=='running')return false;
    const start=audioContext.currentTime+.025;
    const melody=kind==='break'?[880,659.25]:[523.25,659.25,880];
    for(const offset of [0,1.35]){
      for(const [index,frequency] of melody.entries()){
        const at=start+offset+index*.27;
        const gain=audioContext.createGain();
        gain.gain.setValueAtTime(0,at);
        gain.gain.linearRampToValueAtTime(.3,at+.018);
        gain.gain.exponentialRampToValueAtTime(.025,at+.24);
        gain.gain.linearRampToValueAtTime(0,at+.55);
        gain.connect(audioContext.destination);
        for(const [ratio,level] of [[1,.82],[2,.18]]){
          const tone=audioContext.createOscillator();
          const harmonic=audioContext.createGain();
          tone.frequency.value=frequency*ratio;
          harmonic.gain.value=level;
          tone.connect(harmonic).connect(gain);
          tone.start(at);
          tone.stop(at+.55);
        }
      }
    }
    return true;
  }catch{return false;}
}

export function prepareFocusAudio(){
  const Context=globalThis.AudioContext||globalThis.webkitAudioContext;
  if(!Context)return;
  try{audioContext??=new Context();if(audioContext.state==='suspended')audioContext.resume().catch(()=>{});}catch{}
}
