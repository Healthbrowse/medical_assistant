import {accountRequest,getAccessToken} from './account-client.js';

// This activity endpoint stores topic references; saved conversations use chat-history.js.
export async function recordTopic(topic,kind,section=1){
  try{
    if(!sessionStorage.getItem('hb-supabase-session') || !await getAccessToken())return;
    const {settings}=await accountRequest('/api/me/settings');
    if(settings?.saveHistory)await accountRequest('/api/me/history',{method:'POST',body:{topic,kind,section}});
  }catch{} // A personal-service outage cannot block a public search.
}
let current;
document.addEventListener('healthbrowse-session-cleared',()=>{current=null});
export function saveControls(topic){
  if(current?.topic===topic)return current.group;
  const group=document.createElement('div');group.className='guide-actions topic-save-actions';
  group.setAttribute('role','group');group.setAttribute('aria-label','Save this topic');
  current={topic,group};
  const notice=document.createElement('span');notice.setAttribute('role','status');notice.className='topic-save-status';
  const savedLink=document.createElement('a');savedLink.href='/account.html#saved';savedLink.textContent='View saved items';
  const buttons=new Map();
  function markSaved(kind){
    const button=buttons.get(kind);
    if(!button)return;
    button.dataset.saved='true';button.disabled=true;
    button.textContent=kind==='bookmark'?'Bookmarked':'Added to favourites';
  }
  for(const kind of ['bookmark','favourite']){
    const button=document.createElement('button');button.type='button';button.className='act';buttons.set(kind,button);
    button.textContent=kind==='bookmark'?'Bookmark topic':'Add to favourites';
    button.onclick=async()=>{
      button.disabled=true;notice.textContent='Saving…';
      try{
        const {item}=await accountRequest('/api/me/saved',{method:'POST',body:{topic,kind,title:topic,url:''}});
        if(!item?.id)throw new Error('The save could not be confirmed. Please retry.');
        markSaved(kind);notice.textContent=kind==='bookmark'?'Bookmark saved.':'Favourite saved.';
      }catch(error){notice.textContent=error.message;button.disabled=button.dataset.saved==='true'}
    };
    group.append(button);
  }
  group.append(savedLink,notice);
  accountRequest('/api/me/saved?'+new URLSearchParams({topic})).then(({items})=>{
    for(const item of items||[])if(item.topic===topic&&!item.url)markSaved(item.kind);
  }).catch(()=>{}); // Saving still works if the initial status read fails.
  return group;
}
