import {randomBytes,createHmac,hkdfSync,createHash} from 'node:crypto';
export const documentKey=randomBytes(32).toString('base64');
export const scanBytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jGuQAAAAASUVORK5CYII=','base64');
export function applicationInit(fields,uid,issuer='https://auth.example',key=documentKey){
 const expires=Date.now()+120000;
 const hkey=hkdfSync('sha256',Buffer.from(key,'base64'),Buffer.alloc(32),'HealthBrowse/v1/proof',32);
 const data=[issuer,uid,'image/png',createHash('sha256').update(scanBytes).digest('base64'),expires];
 const proof=expires+'.'+createHmac('sha256',hkey).update(JSON.stringify(data)).digest('base64');
 const body=new FormData();for(const [name,value] of Object.entries(fields))body.set(name,String(value));
 body.set('proof',proof);body.set('license',new Blob([scanBytes],{type:'image/png'}),'synthetic.png');
 return {method:'POST',body};
}
