const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('studyflowWidget',Object.freeze({
 load:()=>ipcRenderer.invoke('studyflow:widget:load'),
 action:input=>ipcRenderer.invoke('studyflow:widget:action',input),
 onUpdate:fn=>{const listener=(_event,value)=>fn(value);ipcRenderer.on('studyflow:widget:update',listener);return ()=>ipcRenderer.removeListener('studyflow:widget:update',listener);}
}));
