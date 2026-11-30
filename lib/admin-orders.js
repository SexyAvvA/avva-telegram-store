const fmt=n=>Number(n).toLocaleString("ru-RU")+" сум";
const esc=x=>String(x??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const short=(x,n)=>Array.from(String(x??"").replace(/\s+/g," ")).slice(0,n).join("");
const labels={awaiting_payment:"🟠 Ожидает подтверждения / оплаты",paid:"🟢 Оплачен",processing:"🛠 В обработке",shipped:"🚚 Отправлен",delivered:"✅ Доставлен",cancelled:"❌ Отменён",refunded:"↩️ Возврат",payment_failed:"⚠️ Ошибка оплаты"};
const orderLabel=o=>o.status==="awaiting_payment"?(o.delivery_confirmed_at?"🟡 Ожидает оплаты":"🆕 Новый предзаказ"):(labels[o.status]||o.status);
const payment={unpaid:"Не оплачен",paid:"Оплачен",refunded:"Возвращён",failed:"Ошибка оплаты"};
const allowed=o=>o.status==="awaiting_payment"&&o.payment_status==="unpaid"?[...(o.delivery_confirmed_at?[["paid","💳 Отметить оплату"]]:[]),["cancelled","✕ Отменить заказ"]]:o.status==="paid"?[["processing","📦 В обработку"]]:o.status==="processing"?[["shipped","🚚 Отправлен"]]:o.status==="shipped"?[["delivered","✅ Доставлен"]]:[];
const button=(text,callback_data)=>({text,callback_data});
const getOrder=async(db,id)=>(await db("orders?id=eq."+id+"&select=id,order_number,customer_telegram_id,customer_name,customer_phone,delivery_address,subtotal_uzs,delivery_fee_uzs,delivery_confirmed_at,total_uzs,status,payment_status,created_at,updated_at"))[0];
export async function adminOrderPayload(db,id){
 const o=await getOrder(db,id);if(!o)return null;
 const items=await db("order_items?order_id=eq."+id+"&select=product_title,size,color,quantity,line_total_uzs");
 const body=items.map((p,i)=>"👕 <b>"+(i+1)+". "+esc(short(p.product_title,items.length>5?40:100))+"</b>\n📏 "+esc(short(p.size,24))+" · 🎨 "+esc(short(p.color,28))+" · "+p.quantity+" шт.\n💰 "+fmt(p.line_total_uzs)).join("\n\n");
 const date=o.created_at?new Date(o.created_at).toLocaleString("ru-RU",{timeZone:"Asia/Tashkent",dateStyle:"short",timeStyle:"short"}):"—";
 const rows=[];
 if(o.status==="awaiting_payment"&&o.payment_status==="unpaid")rows.push([button(o.delivery_confirmed_at?"✏️ Изменить доставку":"🚚 Подтвердить наличие и доставку","ao:quote:"+id)]);
 for(const [s,label] of allowed(o))rows.push([button(label,"ao:ask:"+id+":"+s)]);
 if(/^\d{1,20}$/.test(String(o.customer_telegram_id)))rows.push([{text:"💬 Написать клиенту",url:"tg://user?id="+o.customer_telegram_id}]);
 rows.push([button("🔄 Обновить","ao:open:"+id),button("📋 Все заказы","ao:list:0")]);
 return {text:"𝐀𝐯𝐯𝐀 / <b>УПРАВЛЕНИЕ ЗАКАЗОМ</b>\n<b>№"+esc(o.order_number)+"</b> · "+esc(date)+"\n"+esc(orderLabel(o))+"\n\n<b>01 / ТОВАРЫ</b>\n"+body+"\n\n<b>02 / КЛИЕНТ</b>\n👤 "+esc(o.customer_name)+"\n📱 <code>"+esc(o.customer_phone)+"</code>\n📍 "+esc(short(o.delivery_address,500))+"\n\n<b>03 / ФИНАНСЫ</b>\n🛍 Товары: "+fmt(o.subtotal_uzs??o.total_uzs)+"\n🚚 Доставка: "+(o.delivery_confirmed_at?fmt(o.delivery_fee_uzs):"Уточняется")+"\n💰 <b>Текущая сумма: "+fmt(o.total_uzs)+"</b>\n💳 Оплата: "+esc(payment[o.payment_status]||o.payment_status)+"\n\n<i>AvvA · Dress perception</i>",parse_mode:"HTML",reply_markup:{inline_keyboard:rows}};
}
export async function adminOrderList(db,telegram,owner){
 const orders=await db("orders?order=created_at.desc&limit=20&select=id,order_number,customer_name,total_uzs,status,delivery_confirmed_at");
 await telegram("sendMessage",{chat_id:owner,text:"𝐀𝐯𝐯𝐀 / <b>ЗАКАЗЫ</b>\n\n"+(orders.length?"Последние "+orders.length+" · Выбери заказ для управления.":"Заказов пока нет."),parse_mode:"HTML",reply_markup:{inline_keyboard:orders.map(o=>[button(orderLabel(o).split(" ")[0]+" №"+o.order_number+" · "+short(o.customer_name,18)+" · "+fmt(o.total_uzs),"ao:open:"+o.id)])}});
}
async function sendCard(db,telegram,owner,id,query){
 const p=await adminOrderPayload(db,id);
 if(!p){await telegram("sendMessage",{chat_id:owner,text:"Заказ не найден."});return;}
 if(query?.message?.message_id){
  try{await telegram("editMessageText",{chat_id:owner,message_id:query.message.message_id,...p});return;}catch(e){if(e.notModified)return;
   if(e.status!==400)throw e;}
 }
 await telegram("sendMessage",{chat_id:owner,...p});
}
export async function adminOrderCallback(db,telegram,owner,query){
 const [,cmd,id,target]=String(query.data).split(":");
 const answer=(text)=>telegram("answerCallbackQuery",{callback_query_id:query.id,...(text?{text,show_alert:true}:{})});
 if(String(query.from?.id)!==owner||String(query.message?.chat?.id)!==owner||query.message?.chat?.type!=="private"){await answer("Нет доступа");return;}
 await answer();
 if(cmd==="list"){await adminOrderList(db,telegram,owner);return;}
 if(!/^\d{1,18}$/.test(id||""))return;
 if(cmd==="open"){await sendCard(db,telegram,owner,id,query);return;}
 const o=await getOrder(db,id);
 if(!o)return;
 if(cmd==="quote"&&o.status==="awaiting_payment"&&o.payment_status==="unpaid"){
  await telegram("sendMessage",{chat_id:owner,text:"🚚 Подтверждение наличия и доставки\nЗаказ №"+o.order_number+"\n\nПроверь наличие товара. Ответь на это сообщение суммой доставки в сумах (0 — бесплатно). После этого клиент получит итоговую стоимость.\n\nAVVA_QUOTE:"+id,reply_markup:{force_reply:true,input_field_placeholder:"Стоимость доставки, сум"}});return;
 }
 if(!allowed(o).some(([s])=>s===target)){await sendCard(db,telegram,owner,id,query);return;}
 if(cmd==="ask"){
  await telegram("sendMessage",{chat_id:owner,text:"Заказ №"+o.order_number+"\n"+(target==="paid"?"Подтверди только если деньги действительно поступили.":target==="cancelled"?"Отменить неоплаченный заказ?":"Подтвердить новый статус: "+labels[target]+"?"),reply_markup:{inline_keyboard:[[button("✅ Да, подтвердить","ao:set:"+id+":"+target)],[button("‹ К заказу","ao:open:"+id)]]}});return;
 }
 if(cmd!=="set")return;
 const patch={status:target,updated_at:new Date().toISOString()};
 if(target==="paid")patch.payment_status="paid";
 const changed=await db("orders?id=eq."+id+"&status=eq."+o.status+"&payment_status=eq."+o.payment_status+(target==="paid"?"&delivery_confirmed_at=eq."+encodeURIComponent(o.delivery_confirmed_at):""),"PATCH",patch);
 if(!changed.length){await sendCard(db,telegram,owner,id,query);return;}
 let sent=true;try{await telegram("sendMessage",{chat_id:o.customer_telegram_id,text:"AvvA · Заказ №"+o.order_number+"\n"+labels[target]});}catch{sent=false;}
 await telegram("sendMessage",{chat_id:owner,text:"✅ Статус сохранён."+(sent?" Клиент уведомлён.":" ⚠️ Не удалось уведомить клиента. Свяжись с ним вручную.")});
 await sendCard(db,telegram,owner,id,query);
}
export async function adminQuoteInput(db,telegram,owner,message){
 const match=message.reply_to_message?.from?.is_bot&&String(message.reply_to_message.text||"").match(/\nAVVA_QUOTE:(\d{1,18})$/);
 if(!match)return false;
 const raw=String(message.text||"").trim();
 if(!/^\d{1,9}$/.test(raw)){await telegram("sendMessage",{chat_id:owner,text:"Ответь на исходное сообщение целой суммой в сумах (0 — бесплатно)."});return true;}
 const id=match[1],o=await getOrder(db,id),fee=Number(raw);
 if(!o||o.status!=="awaiting_payment"||o.payment_status!=="unpaid"){await telegram("sendMessage",{chat_id:owner,text:"Заказ уже изменён. Открой его заново."});return true;}
 const subtotal=Number(o.subtotal_uzs??o.total_uzs),total=subtotal+fee;
 const changed=await db("orders?id=eq."+id+"&status=eq.awaiting_payment&payment_status=eq.unpaid&total_uzs=eq."+o.total_uzs+"&delivery_fee_uzs=eq."+o.delivery_fee_uzs+(o.delivery_confirmed_at?"&delivery_confirmed_at=eq."+encodeURIComponent(o.delivery_confirmed_at):"&delivery_confirmed_at=is.null"),"PATCH",{delivery_fee_uzs:fee,total_uzs:total,delivery_confirmed_at:new Date().toISOString(),updated_at:new Date().toISOString()});
 if(!changed.length){await telegram("sendMessage",{chat_id:owner,text:"Заказ изменился. Повтори действие из новой карточки."});return true;}
 let sent=true;try{await telegram("sendMessage",{chat_id:o.customer_telegram_id,text:"AvvA · Заказ №"+o.order_number+"\n✅ Наличие подтверждено менеджером\n🛍 Товары: "+fmt(subtotal)+"\n🚚 Доставка: "+fmt(fee)+"\n💰 Итого: "+fmt(total)+"\nДля оплаты свяжись с менеджером."});}catch{sent=false;}
 await telegram("sendMessage",{chat_id:owner,text:"✅ Стоимость сохранена."+(sent?" Клиент уведомлён.":" ⚠️ Не удалось уведомить клиента. Свяжись с ним вручную.")});
 await sendCard(db,telegram,owner,id);return true;
}
