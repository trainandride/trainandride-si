/* Service worker za obvestila (Level up). Ne predpomni vsebine. */
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
  let d={};
  try{d=e.data.json()}catch(_){d={body:e.data?e.data.text():''}}
  e.waitUntil(self.registration.showNotification(d.title||'Level up ❄️',{
    body:d.body||'',icon:'/icons/icon-192.png',badge:'/icons/icon-192.png',
    tag:'levelup-reminder',data:{url:d.url||'/app/'}
  }));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=(e.notification.data&&e.notification.data.url)||'/app/';
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if(c.url.indexOf('/app/')>-1&&'focus' in c)return c.focus()}
    return self.clients.openWindow(url);
  }));
});
