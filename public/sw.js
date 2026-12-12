self.addEventListener('push',e=>{
 let p;try{p=e.data.json()}catch{p={title:'NeeDoh Hunter',body:'Check the dashboard for updates.'}}
 e.waitUntil(self.registration.showNotification(p.title,{body:p.body,icon:'/icon.png',tag:p.tag,data:{url:'/'}}));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const tabs=await clients.matchAll({type:'window',includeUncontrolled:true});if(tabs.length)return tabs[0].focus();return clients.openWindow('/')})())});
