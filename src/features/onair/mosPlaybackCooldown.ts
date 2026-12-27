export const MOS_PLAYBACK_COOLDOWN_MS=1000

/** Accept the first command for each MOS identity during each cooldown window. */
export function createMosPlaybackCooldown(){
 const acceptedAt=new Map<string,number>()
 return (identity:string,now=performance.now()):boolean=>{
  for(const [key,time] of acceptedAt)if(now-time>=MOS_PLAYBACK_COOLDOWN_MS)acceptedAt.delete(key)
  if(acceptedAt.has(identity))return false
  acceptedAt.set(identity,now)
  return true
 }
}
