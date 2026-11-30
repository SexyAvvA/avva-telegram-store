import {randomBytes} from "node:crypto";
const escParam = x=>encodeURIComponent(String(x));
const customerPath=id=>"order_sessions?customer_telegram_id=eq."+escParam(id)+"&kind=eq.cart&prompt_message_id=eq.-1";
const validProduct=p=>p&&Number.isSafeInteger(Number(p.price_uzs))&&Number(p.price_uzs)>0&&Array.isArray(p.sizes)&&p.sizes.length&&Array.isArray(p.colors)&&p.colors.length;
const stock=(p,size,color)=>Object.keys(p.stock||{}).length?Number(p.stock[size+"|"+color]||0):20;
export function choices(p,step){return step==="size"?p.sizes.filter(s=>p.colors.some(c=>stock(p,s,c)>=p.quantity)):p.colors.filter(c=>stock(p,p.size,c)>=p.quantity);}
export function stepBack(s){if(s.step==="size"){if(s.index===0)return false;s.index--;s.step="color";}else if(s.step==="color")s.step="size";else if(s.step==="quantity")s.step="color";else if(s.step==="name"){s.index=s.items.length-1;s.step=s.mode==="direct"?"quantity":"color";}else if(s.step==="phone")s.step="name";else if(s.step==="address")s.step="phone";else if(s.step==="review")s.step="address";else return false;return true;}
const menu={keyboard:[[{text:"✨ Новинки"},{text:"🛒 Корзина"}],[{text:"📦 Мои заказы"},{text:"💬 Поддержка"}]],resize_keyboard:true,is_persistent:true};
const fmt=n=>Number(n).toLocaleString("ru-RU")+" сум";
const total=s=>s.items.reduce((n,p)=>n+p.price*p.quantity,0);
export async function notifyNext(db,telegram,owner){
 const jobs=await db("rpc/avva_claim_notification","POST",{}), job=jobs?.[0];
 if(!job)return false;
 const path="notification_outbox?id=eq."+job.id+"&status=eq.sending&attempts=eq."+job.attempts;
 try{
  const o=(await db("orders?id=eq."+job.order_id+"&select=order_number,customer_name,customer_phone,delivery_address,total_uzs"))[0];
  const items=await db("order_items?order_id=eq."+job.order_id+"&select=product_title,size,color,quantity");
  if(!o)throw Error("ORDER_MISSING");
  const body="📦 Новый предзаказ №"+o.order_number+"\n\n"+items.map(p=>p.product_title+" × "+p.quantity+" / "+p.size+" / "+p.color).join("\n").slice(0,1800)+"\n\n"+fmt(o.total_uzs)+" без доставки\n"+o.customer_name+"\n"+o.customer_phone+"\n"+o.delivery_address+"\n\nПодтверди наличие и доставку до оплаты.";
  const result=await telegram("sendMessage",{chat_id:owner,text:body});
  await db(path,"PATCH",{status:"sent",lease_until:null,telegram_message_id:result.result.message_id,last_error_code:null});
 }catch(e){
  const code=Number(e.status||0),terminal=code===403||code===401||job.attempts>=10;
  const delay=Math.max(Number(e.retryAfter||0)*1000,Math.min(3600000,30000*2**Math.min(job.attempts,7)));
  await db(path,"PATCH",{status:terminal?"failed":"pending",lease_until:null,next_attempt_at:new Date(Date.now()+delay).toISOString(),last_error_code:code?"HTTP_"+code:"DELIVERY_ERROR"});
 }
 return true;
}
export async function guidedCheckout({db,telegram,showCart},chatId,owner,message,query){
 const path=customerPath(chatId),action=query?.data||"",rows=await db(path),session=rows[0];
 let s=session?.checkout_state;
 const say=(text,reply_markup)=>telegram("sendMessage",{chat_id:chatId,text,reply_markup});
 const token=(a,i)=>"gc:"+s.nonce+":"+s.rev+":"+a+(i===undefined?"":":"+i);
 const keyboard=(a)=>({inline_keyboard:a});
 const controls=()=>[[{text:"‹ Назад",callback_data:token("back")}],[{text:"✕ Отмена",callback_data:token("cancel")}]];
 const show=async()=>{
  if(s.step==="size"||s.step==="color"){
   const p=s.items[s.index], vals=choices(p,s.step);
   await say("𝐀𝐯𝐯𝐀 · ПРЕДЗАКАЗ\n\n"+p.title+"\n"+(s.step==="size"?"Выбери размер":"Выбери цвет")+" · "+(s.index+1)+"/"+s.items.length+(vals.length?"":"\nВариант недоступен. Вернись назад или обратись к менеджеру."),keyboard(vals.map((v,i)=>[{text:String(v),callback_data:token("pick",i)}]).concat(controls())));
  }else if(s.step==="quantity"){
   const p=s.items[s.index],max=Math.min(5,stock(p,p.size,p.color));
   await say("Количество · "+p.title,keyboard([Array.from({length:max},(_,i)=>({text:String(i+1),callback_data:token("qty",i+1)})),...controls()].filter(a=>a.length)));
  }else if(s.step==="name")await say("👤 Имя и фамилия\nВведи имя и фамилию. Контакты нужны только для оформления доставки.",keyboard(controls()));
  else if(s.step==="phone")await say("📱 Номер телефона\nОтправь свой контакт или введи номер.",{keyboard:[[{text:"📱 Отправить номер",request_contact:true}],[{text:"‹ Назад"},{text:"✕ Отмена"}]],resize_keyboard:true,one_time_keyboard:true});
  else if(s.step==="address")await say("📍 Адрес доставки\nГород, улица, дом.",{keyboard:[[{text:"‹ Назад"},{text:"✕ Отмена"}]],resize_keyboard:true});
  else if(s.step==="review"){
   await say("Проверь данные заказа.",{remove_keyboard:true});
   await say("𝐀𝐯𝐯𝐀 · ТВОЙ ЗАКАЗ\n\n"+s.items.map(p=>p.title+" × "+p.quantity+" / "+p.size+" / "+p.color+" — "+fmt(p.quantity*p.price)).join("\n").slice(0,2200)+"\n\n"+s.name+"\n"+s.phone+"\n"+s.address+"\n\nТовары: "+fmt(total(s))+"\nНаличие и доставка подтверждаются менеджером. Пока не переводи деньги.",keyboard([[{text:"✓ Подтвердить предзаказ",callback_data:token("confirm")}],...controls()]));
  }else if(s.step==="complete")await say("✓ Предзаказ №"+s.orderNo+" принят. Менеджер подтвердит наличие и доставку. Пока не переводи деньги.",menu);
 };
 if(action==="checkout:0"||/^order:\d+$/.test(action)){
  const direct=action.startsWith("order:"),id=action.split(":")[1];
  const cart=direct?[{product_id:id,quantity:1}]:await db("cart_items?customer_telegram_id=eq."+escParam(chatId)+"&select=id,product_id,quantity&order=id.asc");
  if(!cart.length||cart.length>20){await say("Корзина пуста или слишком велика. Выбери до 20 моделей.");return true;}
  const items=[];
  for(const c of cart){
   const p=(await db("products?id=eq."+escParam(c.product_id)+"&status=eq.published&select=id,title,price_uzs,sizes,colors,stock_by_variant"))[0];
   if(!validProduct(p)){await say("Цена или варианты товара уточняются. Свяжись с менеджером.");return true;}
   items.push({cartId:c.id??null,id:p.id,title:p.title,price:Number(p.price_uzs),quantity:Number(c.quantity),sizes:p.sizes,colors:p.colors,stock:p.stock_by_variant||{}});
  }
  const next={nonce:randomBytes(8).toString("hex"),rev:0,step:"size",index:0,mode:direct?"direct":"cart",items};
  if(session){const filter=path+"&id=eq."+session.id+(s?.nonce?"&checkout_state->>nonce=eq."+escParam(s.nonce)+"&checkout_state->>rev=eq."+s.rev:"");const saved=await db(filter,"PATCH",{checkout_state:next,created_at:new Date().toISOString()});if(!saved.length){await say("Открой оформление заново.");return true;}}
  else{try{await db("order_sessions","POST",[{customer_telegram_id:chatId,prompt_message_id:-1,kind:"cart",checkout_state:next}]);}catch{await say("Оформление уже открыто. Попробуй ещё раз.");return true;}}
  s=next;await show();return true;
 }
 if(!s?.nonce){if(action.startsWith("gc:")){await say("Экран устарел. Открой каталог или корзину.");return true;}return false;}
 if(action.startsWith("gc:")){
  const [_,nonce,rev,cmd]=action.split(":");
  if(nonce!==s.nonce||String(s.rev)!==rev){await say("Экран устарел. Используй последние кнопки.");return true;}
  if(s.step==="complete"){await show();return true;}
 }else if(query)return false;
 if(s.step==="complete")return false;
 const input=message?.text?.trim()||"", cmd=action.split(":")[3]||"", idx=Number(action.split(":")[4]);
 const expired=Date.now()-new Date(session.created_at).getTime()>86400000;
 const base=path+"&id=eq."+session.id+"&checkout_state->>nonce=eq."+escParam(s.nonce)+"&checkout_state->>rev=eq."+s.rev;
 if(expired||cmd==="cancel"||["✕ Отмена","❌ Отмена","/cancel","/start"].includes(input)){
  await db(base,"DELETE");await say(expired?"Сессия истекла. Начни заново.":"Оформление отменено. Корзина сохранена.",menu);return true;
 }
 if(message&&Number(message.message_id)<=Number(s.lastMessage||0))return true;
 if(cmd==="confirm"&&s.step==="review"){
  let result;
  try{result=await db("rpc/avva_confirm_checkout","POST",{p_customer:chatId,p_session:session.id,p_nonce:s.nonce,p_revision:s.rev});}catch(e){await say("Не удалось подтвердить заказ. Проверь «Мои заказы». Если заказа нет, начни заново.");return true;}
  const order=result?.[0];if(!order)throw Error("CHECKOUT_RESULT_MISSING");
  try{await notifyNext(db,telegram,owner);}catch{console.error("Notification dispatch deferred");}
  await say("✓ Предзаказ №"+order.order_no+" принят. Менеджер подтвердит наличие и доставку. Пока не переводи деньги.",menu);return true;
 }
 if(cmd==="back"||["‹ Назад","🔙 Назад"].includes(input)){if(!stepBack(s)){await db(base,"DELETE");if(s.mode==="cart")await showCart(chatId);else await say("Выбор отменён. Открой каталог.",menu);return true;}}
 else if(cmd==="pick"&&["size","color"].includes(s.step)){
  const p=s.items[s.index],vals=choices(p,s.step);if(!Number.isInteger(idx)||!vals[idx]){await show();return true;}
  if(s.step==="size"){p.size=vals[idx];s.step="color";}else{p.color=vals[idx];if(s.mode==="direct")s.step="quantity";else if(s.index+1<s.items.length){s.index++;s.step="size";}else s.step="name";}
 }else if(cmd==="qty"&&s.step==="quantity"){
  const p=s.items[s.index];if(!Number.isInteger(idx)||idx<1||idx>Math.min(5,stock(p,p.size,p.color)))return true;p.quantity=idx;s.step="name";
 }else if(message&&s.step==="name"&&input.length>=2&&input.length<=100&&!input.startsWith("/")){s.name=input;s.step="phone";}
 else if(message&&s.step==="phone"){
  const phone=message.contact?.user_id===message.from?.id?message.contact.phone_number:input;
  if(!/^\+?[0-9 ()-]{7,20}$/.test(phone||"")||String(phone).replace(/\D/g,"").length<7){await say("Введи корректный номер телефона.");return true;}s.phone=phone;s.step="address";
 }else if(message&&s.step==="address"&&input.length>=5&&input.length<=500&&!input.startsWith("/")){s.address=input;s.step="review";}
 else{await show();return true;}
 if(message)s.lastMessage=message.message_id;
 s.rev++;const saved=await db(base,"PATCH",{checkout_state:s});if(!saved.length){await say("Экран обновился. Используй последние кнопки.");return true;}await show();return true;
}
