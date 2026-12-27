import type {ReceivedRequest,ReceiverInfo,DevGraphicPreview} from './contracts'
import type { LiveBoardApi } from '../liveboard/runtime'
declare global { interface Window { lbPortalApi:{getInfo:()=>Promise<ReceiverInfo>;getRequests:()=>Promise<ReceivedRequest[]>;clearRequests:()=>Promise<void>;onRequestReceived:(listener:(request:ReceivedRequest)=>void)=>()=>void;onRequestUpdated:(listener:(request:ReceivedRequest)=>void)=>()=>void;openDevPreview:()=>Promise<void>;getDevPreview:()=>Promise<DevGraphicPreview|null>;onDevPreviewUpdated:(listener:(preview:DevGraphicPreview|null)=>void)=>()=>void};liveBoardApi:LiveBoardApi } }
export {}
