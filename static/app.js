(function () {
  const authCard=document.getElementById("authCard");
  const meInfo=document.getElementById("meInfo");
  const logoutBtn=document.getElementById("logoutBtn");
  const searchBox=document.getElementById("searchBox");
  const userList=document.getElementById("userList");
  const dialogList=document.getElementById("dialogList");
  const messagesEl=document.getElementById("messages");
  const sendForm=document.getElementById("sendForm");
  const msgInput=document.getElementById("msgInput");
  const sendBtn=document.getElementById("sendBtn");
  const peerTitle=document.getElementById("peerTitle");
  const statusLine=document.getElementById("statusLine");
  const tabLogin=document.getElementById("tabLogin");
  const tabSignup=document.getElementById("tabSignup");
  const loginPane=document.getElementById("loginPane");
  const signupPane=document.getElementById("signupPane");
  const loginUsername=document.getElementById("loginUsername");
  const loginPassword=document.getElementById("loginPassword");
  const loginBtn=document.getElementById("loginBtn");
  const loginError=document.getElementById("loginError");
  const signupUsername=document.getElementById("signupUsername");
  const signupDisplay=document.getElementById("signupDisplay");
  const signupPassword=document.getElementById("signupPassword");
  const signupBtn=document.getElementById("signupBtn");
  const signupError=document.getElementById("signupError");
  const emojiBtn=document.getElementById("emojiBtn");
  const emojiPanel=document.getElementById("emojiPanel");
  const EMOJIS="😀😁😂🤣😃😄😅😉😊😋😍😘😜🤗🤔🤨😐😑😶🙄😴🤤😷🤒🤕🤢🤮🤧🥳😎🤓😡😤😭😱🤯👍👎🙏👏🙌👌✌️🤝💪🔥✨⭐⚡❤️🩷💙💚💛💜💔✅❌❗❓🚀🎉🍀🍻🍕☕🍫".split("");
  const beep=document.getElementById("beep");

  const meAvatar=document.getElementById("meAvatar");
  const avatarInput=document.getElementById("avatarInput");

  async function uploadAvatar(file){
    const fd=new FormData();
    fd.append("file", file);
    const res=await fetch("/api/upload_avatar",{method:"POST", body: fd, headers:{ "Authorization":"Bearer "+TOKEN }});
    if(!res.ok) throw new Error("Ngarkimi i avatarit dështoi");
    const data=await res.json();
    if (data.avatar){ meAvatar.src=data.avatar; meAvatar.classList.remove("hidden"); }
  }
  avatarInput?.addEventListener("change", async (e)=>{
    const f=e.target.files && e.target.files[0];
    if (!f) return;
    try{ await uploadAvatar(f); setStatus("Avatar u përditësua"); }catch{ setStatus("Ngarkimi i avatarit dështoi"); }
    e.target.value="";
  });


  let TOKEN=null, ME=null, MODE=null, PEER=null, ROOM="all";
  let WS_NOTIFY=null, WS_DM=null, WS_ROOM=null;
  let dmDelay=1000, notifyDelay=1000, roomDelay=1000;
  let unseen={};
  const dialogs=new Map();

  let refreshing=null;
  async function callRefresh(){
    if (refreshing) return refreshing;
    refreshing = fetch("/api/refresh",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:TOKEN})})
      .then(async r=>{ if(!r.ok) throw new Error("refresh"); const d=await r.json(); if(d.ok&&d.token){ TOKEN=d.token; localStorage.setItem("chat_token",TOKEN); return TOKEN;} throw new Error(); })
      .finally(()=>{ refreshing=null; });
    return refreshing;
  }

  async function fetchJSON(url,opts={}){
    const headers=Object.assign({"Content-Type":"application/json"},(opts.headers||{}));
    if (TOKEN) headers["Authorization"]="Bearer "+TOKEN;
    let res = await fetch(url,Object.assign({headers,credentials:"omit"},opts));
    if (res.status===401){
      try{ await callRefresh();
        const h2=Object.assign({},headers,{"Authorization":"Bearer "+TOKEN});
        res = await fetch(url,Object.assign({headers:h2,credentials:"omit"},opts));
      }catch{}
    }
    if (!res.ok){ let t=""; try{ t=await res.text(); }catch{}; throw new Error(t||("HTTP "+res.status)); }
    return res.json();
  }
  function setStatus(t){ statusLine.textContent=t; }
  function clearMessages(){ messagesEl.innerHTML=""; }
  function fmtTime(ts){ return new Date(ts*1000).toLocaleTimeString(); }
  function keyForDM(u){ return "dm:"+u; }
  function keyForRoom(r){ return "room:"+r; }
  
  function toast(txt){
    const t=document.createElement("div");
    t.className="fixed bottom-4 right-4 bg-black text-white text-sm px-3 py-2 rounded-lg shadow-lg opacity-90";
    t.textContent=txt;
    document.body.appendChild(t);
    setTimeout(()=>{ try{document.body.removeChild(t)}catch{}; }, 2500);
  }

  
  // --- Robust notifications ---
  async function ensureNotifyPermission(){
    try{
      if (!("Notification" in window)) return false;
      if (Notification.permission === "granted") return true;
      const res = await Notification.requestPermission();
      return res === "granted";
    }catch{ return false; }
  }
  function notify(title, body){
    try{ if (beep) { try{beep.currentTime=0;}catch{}; try{beep.play();}catch{} } }catch{}
    try {
      if ("Notification" in window && Notification.permission==="granted"){
        new Notification(title || "Mesazh i ri", { body: body || "", icon: "/static/icon-192.png" });
      } else {
        // Fallback: flash title
        if (document.hidden) document.title="🔔 Mesazh i ri!";
      }
    } catch {}
  }
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden) document.title="Chat"; });
function appendMessage(m){
    const mine=m.from===ME;
    const wrap=document.createElement("div");
    wrap.className="flex "+(mine?"justify-end":"justify-start");
    const b=document.createElement("div"); b.className="max-w-[75%] rounded-2xl px-3 py-2 "+(mine?"bg-black text-white":"bg-gray-100");
    const who=document.createElement("div"); who.className="text-[10px] opacity-60";
    who.textContent=(mine?("Ju • "):(m.from+" • "))+fmtTime(m.ts);
    const t=document.createElement("div"); t.textContent=m.text;
    b.appendChild(who); b.appendChild(t); wrap.appendChild(b); messagesEl.appendChild(wrap);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function keepAlive(ws){ try{ws.send(JSON.stringify({type:"ping"}));}catch{} setTimeout(()=>{ if(ws.readyState===1) keepAlive(ws); },20000); }

  function openNotifyWS(){
    if (WS_NOTIFY) try{WS_NOTIFY.close();}catch{}
    const proto=location.protocol==="https:"?"wss:":"ws:";
    WS_NOTIFY=new WebSocket(`${proto}//${location.host}/ws/notify?token=${encodeURIComponent(TOKEN)}`);
    WS_NOTIFY.onopen=()=>{ notifyDelay=1000; keepAlive(WS_NOTIFY); };
    WS_NOTIFY.onmessage=(ev)=>{
      try{
        const msg=JSON.parse(ev.data);
        if (msg.type==="message") {
          const other=(msg.from===ME)?msg.to:msg.from;
          const k=keyForDM(other);
          const active=MODE==="dm"&&PEER===other;
          bumpDialog(k,msg.ts);
          if (!active) { unseen[k]=(unseen[k]||0)+1; updateDialogBadges(); if(msg.from!==ME) notify(`Mesazh nga ${msg.from if (msg.from!==ME) { try{ notify(`Mesazh nga ${msg.from}`, msg.text); }catch{} } }`, msg.text); }
        }
        if (msg.type==="room") {
          const k=keyForRoom(msg.room||"all");
          const active=MODE==="room"&&(ROOM===(msg.room||"all"));
          bumpDialog(k,msg.ts);
          if (!active) { unseen[k]=(unseen[k]||0)+1; updateDialogBadges(); if(msg.from!==ME) notify(`[Grupi ${msg.room if (msg.from!==ME) { try{ notify(`[Grupi ${msg.room}]`, msg.text); }catch{} } }] ${msg.text}`,""); }
        }
      }catch{}
    };
    WS_NOTIFY.onclose=()=>{ setStatus("Notify WS u mbyll, po rilydhemi..."); setTimeout(openNotifyWS, notifyDelay); notifyDelay=Math.min(notifyDelay*2,15000); };
  }

  function openDMWS(){
    if (!PEER) return; if (WS_DM) try{WS_DM.close();}catch{}
    const proto=location.protocol==="https:"?"wss:":"ws:";
    WS_DM=new WebSocket(`${proto}//${location.host}/ws/dm/${encodeURIComponent(PEER)}?token=${encodeURIComponent(TOKEN)}`);
    WS_DM.onopen=()=>{ setStatus(`Lidhur (DM: ${PEER})`); dmDelay=1000; keepAlive(WS_DM); };
    WS_DM.onmessage=(ev)=>{ try{ const m=JSON.parse(ev.data); appendMessage(m); if(m.from!==ME) { toast("Mesazh i ri (DM)"); } }catch{} };
    WS_DM.onclose=(ev)=>{ setStatus(`WS DM mbyllur (code ${ev.code}). Do rilydhemi...`); setTimeout(openDMWS, dmDelay); dmDelay=Math.min(dmDelay*2,15000); };
  }

  function openRoomWS(){
    if (WS_ROOM) try{WS_ROOM.close();}catch{}
    const proto=location.protocol==="https:"?"wss:":"ws:";
    WS_ROOM=new WebSocket(`${proto}//${location.host}/ws/room/${encodeURIComponent(ROOM)}?token=${encodeURIComponent(TOKEN)}`);
    WS_ROOM.onopen=()=>{ setStatus(`Lidhur (Grupi: ${ROOM})`); roomDelay=1000; keepAlive(WS_ROOM); };
    WS_ROOM.onmessage=(ev)=>{ try{ const m=JSON.parse(ev.data); appendMessage(m); if(m.from!==ME) { toast("Mesazh i ri (Room)"); } }catch{} };
    WS_ROOM.onclose=(ev)=>{ setStatus(`WS Room mbyllur (code ${ev.code}). Do rilydhemi...`); setTimeout(openRoomWS, roomDelay); roomDelay=Math.min(roomDelay*2,15000); };
  }

  function dialogRow(key,item){
    const row=document.createElement("div");
    row.className="py-2 px-2 cursor-pointer hover:bg-gray-50 flex items-center gap-2";
    row.setAttribute("data-key",key);
    const title=(item.type==="room")?`Grupi: ${item.id}`:item.id;
    const left=document.createElement("div");
    left.className="flex-1";
    left.innerHTML=`<div class="font-medium truncate">${title}</div><div class="text-xs text-gray-500">ts: ${item.last_ts||0}</div>`;
    const badge=document.createElement("div"); badge.className="badge ml-2 text-xs bg-black text-white rounded-full px-2 py-0.5 hidden";
    row.appendChild(left); row.appendChild(badge);
    row.addEventListener("click", async ()=>{
      if (item.type==="room"){
        MODE="room"; ROOM=item.id; PEER=null; peerTitle.textContent=`Grupi: "${ROOM}"`; enableSend(true);
        unseen[key]=0; updateDialogBadges();
        clearMessages(); await loadRoom(); openRoomWS();
      } else {
        MODE="dm"; PEER=item.id; ROOM="all"; peerTitle.textContent=`DM me: ${item.id}`; enableSend(true);
        unseen[key]=0; updateDialogBadges();
        clearMessages(); await loadDM(); openDMWS();
      }
      dialogList.querySelectorAll("[data-key]").forEach(r=>r.classList.remove("bg-gray-100"));
      row.classList.add("bg-gray-100");
    });
    return row;
  }

  function renderDialogs(){
    dialogList.innerHTML="";
    const arr=Array.from(dialogs.entries()).map(([k,v])=>({k,v})).sort((a,b)=>(b.v.last_ts||0)-(a.v.last_ts||0));
    for (const {k,v} of arr){ dialogList.appendChild(dialogRow(k,v)); }
    updateDialogBadges();
  }

  function updateDialogBadges(){
    dialogList.querySelectorAll("[data-key]").forEach(row=>{
      const k=row.getAttribute("data-key");
      const n=unseen[k]||0;
      const b=row.querySelector(".badge");
      if (n>0){ b.textContent=n; b.classList.remove("hidden"); } else b.classList.add("hidden");
    });
  }

  async function loadDialogs(){
    const items=await fetchJSON("/api/dialogs");
    dialogs.clear();
    dialogs.set(keyForRoom("all"), {type:"room", id:"all", last_ts:0});
    for (const it of items){
      const key=it.type==="room"?keyForRoom(it.id):keyForDM(it.id);
      dialogs.set(key,it);
    }
    renderDialogs();
  }

  function bumpDialog(key,ts){
    let item=dialogs.get(key);
    if (!item){
      if (key.startsWith("dm:")) item={type:"dm", id:key.substring(3), last_ts:ts||0};
      else item={type:"room", id:key.split(":")[1]||"all", last_ts:ts||0};
    } else { item=Object.assign({}, item, {last_ts: ts||item.last_ts||0}); }
    dialogs.set(key,item); renderDialogs();
  }

  let searchTimer=null;
  async function refreshDirectoryNow(){
    const q=searchBox.value.trim();
    const res=await fetchJSON(`/api/search-users?q=${encodeURIComponent(q)}`);
    userList.innerHTML="";
    for (const u of res.results){
      const row=document.createElement("div");
      row.className="py-2 px-2 cursor-pointer hover:bg-gray-50 flex items-center gap-2";
      row.innerHTML=`<div class="flex-1"><div class="font-medium">${u.display_name||u.username}</div><div class="text-xs text-gray-500">${u.username}</div></div>`;
      row.addEventListener("click", async()=>{
        MODE="dm"; PEER=u.username; ROOM="all"; peerTitle.textContent=`DM me: ${u.username}`; enableSend(true);
        clearMessages(); await loadDM(); openDMWS();
        const k=keyForDM(u.username); unseen[k]=0; bumpDialog(k, Math.floor(Date.now()/1000));
      });
      userList.appendChild(row);
    }
  }
  function refreshDirectory(){ clearTimeout(searchTimer); searchTimer=setTimeout(refreshDirectoryNow,250); }

  async function loadDM(){
    const items=await fetchJSON(`/api/dm?with=${encodeURIComponent(PEER)}&limit=200`);
    clearMessages();
    const frag=document.createDocumentFragment();
    items.forEach((x)=>{
      const m={type:"message",from:x.from_user,to:x.to_user,text:x.text,ts:x.ts};
      const mine=m.from===ME;
      const wrap=document.createElement("div");
      wrap.className="flex "+(mine?"justify-end":"justify-start");
      const b=document.createElement("div"); b.className="max-w-[75%] rounded-2xl px-3 py-2 "+(mine?"bg-black text-white":"bg-gray-100");
      const who=document.createElement("div"); who.className="text-[10px] opacity-60";
      who.textContent=(mine?("Ju • "):(m.from+" • "))+fmtTime(m.ts);
      const t=document.createElement("div"); t.textContent=m.text;
      b.appendChild(who); b.appendChild(t); wrap.appendChild(b); frag.appendChild(wrap);
    });
    messagesEl.appendChild(frag); messagesEl.scrollTop=messagesEl.scrollHeight;
  }
  async function loadRoom(){
    const items=await fetchJSON(`/api/room?room=${encodeURIComponent(ROOM)}&limit=200`);
    clearMessages();
    const frag=document.createDocumentFragment();
    items.forEach((x)=>{
      const m={type:"room",from:x.from_user,text:x.text,ts:x.ts};
      const mine=m.from===ME;
      const wrap=document.createElement("div");
      wrap.className="flex "+(mine?"justify-end":"justify-start");
      const b=document.createElement("div"); b.className="max-w-[75%] rounded-2xl px-3 py-2 "+(mine?"bg-black text-white":"bg-gray-100");
      const who=document.createElement("div"); who.className="text-[10px] opacity-60";
      who.textContent=(mine?("Ju • "):(m.from+" • "))+fmtTime(m.ts);
      const t=document.createElement("div"); t.textContent=m.text;
      b.appendChild(who); b.appendChild(t); wrap.appendChild(wrap);
    });
    messagesEl.appendChild(frag); messagesEl.scrollTop=messagesEl.scrollHeight;
  }

  function enableSend(en){ msgInput.disabled=!en; sendBtn.disabled=!en; }

  function buildEmojiPanel(){
    const panel=document.getElementById("emojiPanel");
    panel.innerHTML="";
    EMOJIS.forEach((e)=>{
      const b=document.createElement("button"); b.type="button"; b.className="px-1"; b.textContent=e;
      b.addEventListener("click",()=>{ msgInput.value=(msgInput.value||"")+e; msgInput.focus(); });
      panel.appendChild(b);
    });
  }
  buildEmojiPanel();
  emojiBtn.addEventListener("click",(ev)=>{
    ev.stopPropagation(); emojiPanel.classList.toggle("hidden");
    const rect=emojiBtn.getBoundingClientRect(); emojiPanel.style.left=rect.left+"px"; emojiPanel.style.top=(rect.top-200)+"px";
  });
  document.addEventListener("click",()=>emojiPanel.classList.add("hidden"));

  sendForm.addEventListener("submit", async (e)=>{
    e.preventDefault();
    const text=msgInput.value.trim(); if(!text) return;
    try{
      dialogs.clear(); clearMessages(); peerTitle.textContent="Zgjidh një bisedë"; msgInput.value=""; msgInput.disabled=true; sendBtn.disabled=true; searchBox.value=""; showAuth();
  });

  searchBox.addEventListener("input", ()=>{ clearTimeout(searchTimer); searchTimer=setTimeout(refreshDirectoryNow,250); });

  boot();
})();
// --- Clean send handler (text only) ---
if (sendForm) {
  sendForm.onsubmit = (e)=>{
    e.preventDefault();
    const text = (msgInput.value||"").trim();
    if (!text) return;
    const payload = { text };
    try {
      if (MODE==="dm" && WS_DM && WS_DM.readyState===1) { WS_DM.send(JSON.stringify(payload)); }
      else if (MODE==="room" && WS_ROOM && WS_ROOM.readyState===1) { WS_ROOM.send(JSON.stringify(payload)); }
    } catch(e) {}
    msgInput.value="";
  };
}
