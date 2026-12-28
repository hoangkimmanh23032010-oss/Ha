const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {Server}=require('socket.io');
const ADMIN='manh2010', ADMIN_PASS=process.env.ADMIN_PASSWORD;
const BET_MS=60000, OPEN_MS=15000, DB=path.join(__dirname,'data.json');
let db={users:{},history:[],chat:[],id:1,secret:crypto.randomBytes(16).toString('hex')};
try{db=JSON.parse(fs.readFileSync(DB))}catch(e){}
const save=()=>fs.writeFile(DB,JSON.stringify(db),()=>{});
const hash=(p,s)=>crypto.scryptSync(p,s,32).toString('hex');
const sign=u=>crypto.createHmac('sha256',db.secret).update(u).digest('hex');
const server=http.createServer((q,r)=>{r.setHeader('Content-Type','text/html; charset=utf-8');fs.createReadStream(path.join(__dirname,'index.html')).pipe(r)});
const io=new Server(server);
let phase='bet', end=0, dice=[1,1,1], bets={};
const get=u=>Object.prototype.hasOwnProperty.call(db.users,u)?db.users[u]:null;
function pools(){const p={tai:0,xiu:0},n={tai:0,xiu:0};for(const b of Object.values(bets)){p[b.side]+=b.amount;n[b.side]++}return {p,n}}
function state(u){const mine={tai:0,xiu:0};if(phase==='bet'&&bets[u])mine[bets[u].side]=bets[u].amount;
  return {phase,id:db.id,left:end-Date.now(),dice:phase==='open'?dice:null,history:db.history,mine,balance:get(u)?.balance||0,...pools()}}
function newRound(){phase='bet';bets={};db.id++;end=Date.now()+BET_MS;
  for(const s of io.sockets.sockets.values())s.emit('round',state(s.data.u));
  save();setTimeout(roll,BET_MS)}
function roll(){phase='open';end=Date.now()+OPEN_MS;dice=[0,0,0].map(()=>crypto.randomInt(1,7));
  const sum=dice[0]+dice[1]+dice[2],outcome=sum>=11?'tai':'xiu';
  for(const [u,b] of Object.entries(bets))if(b.side===outcome)db.users[u].balance+=b.amount*2;
  io.emit('roll',{id:db.id,dice,left:OPEN_MS});
  db.history.push({sessionId:db.id,outcome,sum,dice});db.history=db.history.slice(-30);
  save();setTimeout(newRound,OPEN_MS)}
const time=()=>new Date().toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hour12:false});
function say(m){m.time=time();db.chat=[...db.chat,m].slice(-80);io.emit('chat',db.chat);save()}
io.on('connection',s=>{
  s.emit('round',state());s.emit('chat',db.chat);
  const on=(name,fn)=>s.on(name,(d,cb)=>{if(typeof cb!=='function')return;try{cb(fn(d||{}))}catch(e){cb({error:'Lỗi dữ liệu'})}});
  const enter=u=>{s.data.u=u;return {user:u,token:sign(u),state:state(u)}};
  on('register',({user,pass})=>{user=String(user).trim();
    if(user.length<3||user.length>16||String(pass).length<4)return {error:'Tên 3–16 ký tự, mật khẩu từ 4 ký tự'};
    if(user===ADMIN||user==='__proto__'||get(user))return {error:'Tên đăng nhập đã tồn tại'};
    const salt=crypto.randomBytes(8).toString('hex');db.users[user]={salt,hash:hash(String(pass),salt),balance:2000};save();return enter(user)});
  on('login',({user,pass,token})=>{user=String(user).trim();const x=get(user);
    if(!x||!(token?token===sign(user):hash(String(pass),x.salt)===x.hash))return {error:'Sai tên đăng nhập hoặc mật khẩu'};return enter(user)});
  on('logout',()=>{s.data.u=null;return {}});
  on('bet',({side,amount})=>{const u=s.data.u,x=get(u);
    if(!x||phase!=='bet')return {error:'Không thể cược lúc này'};
    if(!['tai','xiu'].includes(side)||!Number.isInteger(amount)||amount<=0||amount>x.balance)return {error:'Số cược không hợp lệ'};
    if(bets[u]&&bets[u].side!==side)return {error:'Mỗi phiên chỉ cược 1 cửa'};
    bets[u]={side,amount:(bets[u]?.amount||0)+amount};x.balance-=amount;save();io.emit('pools',pools());return {state:state(u)}});
  on('say',({text})=>{const u=s.data.u;text=String(text||'').trim().slice(0,160);
    if(u&&text)say({username:u,role:u===ADMIN?'admin':'user',text});return {}});
  on('users',()=>s.data.u===ADMIN?{users:Object.fromEntries(Object.entries(db.users).map(([k,v])=>[k,{balance:v.balance}]))}:{error:'Không có quyền'});
  on('topup',({user,amount,announce})=>{
    if(s.data.u!==ADMIN||!get(user)||!Number.isInteger(amount)||amount<=0)return {error:'Không nạp được'};
    db.users[user].balance+=amount;save();
    for(const c of io.sockets.sockets.values())if(c.data.u===user)c.emit('balance',db.users[user].balance);
    if(announce)say({username:'Hệ thống',role:'system',text:`Admin đã tặng ${amount.toLocaleString('en-US')} xu cho ${user}`});return {}});
});
if(ADMIN_PASS){const salt=crypto.randomBytes(8).toString('hex');
  db.users[ADMIN]={salt,hash:hash(ADMIN_PASS,salt),balance:get(ADMIN)?.balance??100000000}}
newRound();
server.listen(process.env.PORT||3000,()=>console.log('OK'));
