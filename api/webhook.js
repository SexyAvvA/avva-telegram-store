
const checkoutPath=id=>"order_sessions?customer_telegram_id=eq."+encodeURIComponent(id)+"&kind=eq.cart&prompt_message_id=eq.-1";
async function guidedCart(chatId,owner,message,query){
 const path=checkoutPath(chatId), rows=await db(path), session=rows[0], state=session?.checkout_state;
 const action=query?.data||"";
 const say=(text,keyboard)=>telegram("sendMessage",{chat_id:chatId,text,reply_markup:keyboard});
 const kb=buttons=>({inline_keyboard:buttons});
 const cancel=[{text:"❌ Отмена",callback_data:"gc:cancel"}];
 const save=async()=>db(path,"PATCH",{checkout_state:state});
 const fmt=n=>Number(n).toLocaleString("ru-RU")+" сум";
 const menu={keyboard:[[{text:"✨ Новинки"},{text:"🛒 Корзина"}],[{text:"📦 Мои заказы"},{text:"💬 Поддержка"}]],resize_keyboard:true};
 async function show(){
  if(state.step==="size"||state.step==="color"){
   const p=state.items[state.index], key=state.step==="size"?"sizes":"colors", vals=p[key].length?p[key]:["Уточнить"];
   await say("𝐀𝐯𝐯𝐀 · ОФОРМЛЕНИЕ\n\nТовар "+(state.index+1)+" из "+state.items.length+"\n"+p.title+" × "+p.quantity+"\n\n"+(key==="sizes"?"📐 Выбери размер":"🎨 Выбери цвет"),kb(vals.map((v,i)=>[{text:v,callback_data:"gc:pick:"+i}]).concat([[{text:"🔙 Назад",callback_data:"gc:back"}],cancel])));
  }else if(state.step==="name")await say("👤 Как тебя зовут?\n\nВведи имя и фамилию.",kb([[{text:"🔙 Назад",callback_data:"gc:back"}],cancel]));
  else if(state.step==="phone")await say("📱 Номер телефона\n\nНажми кнопку или введи номер вручную.",{keyboard:[[{text:"📱 Отправить номер",request_contact:true}],[{text:"🔙 Назад"},{text:"❌ Отмена"}]],resize_keyboard:true,one_time_keyboard:true});
  else if(state.step==="address")await say("📍 Куда доставить заказ?\n\nНапиши город, улицу и номер дома.",{keyboard:[[{text:"🔙 Назад"},{text:"❌ Отмена"}]],resize_keyboard:true});
  else if(state.step==="review")await say("𝐀𝐯𝐯𝐀 · ТВОЙ ЗАКАЗ\n\n"+state.items.map(p=>p.title+" × "+p.quantity+"\n"+p.size+" / "+p.color+" — "+fmt(p.price*p.quantity)).join("\n\n")+"\n\n👤 "+state.name+"\n📱 "+state.phone+"\n📍 "+state.address+"\n\n💰 Товары: "+fmt(state.items.reduce((n,p)=>n+p.price*p.quantity,0))+"\nДоставка уточняется до оплаты.",kb([[{text:"✅ Подтвердить заказ",callback_data:"gc:confirm"}],[{text:"🔙 Назад",callback_data:"gc:back"}],cancel]));
 }
 if(action==="checkout:0"){
  const cart=await db("cart_items?customer_telegram_id=eq."+encodeURIComponent(chatId)+"&select=id,product_id,quantity&order=id.asc");
  const items=[];
  for(const c of cart){const p=(await db("products?id=eq."+c.product_id+"&status=eq.published&price_uzs=gt.0&select=*"))[0];if(!p){await say("Один из товаров недоступен. Обнови корзину.");return true;}items.push({cartId:c.id,id:p.id,title:p.title,price:Number(p.price_uzs),quantity:Number(c.quantity),sizes:p.sizes||[],colors:p.colors||[]});}
  if(!items.length){await say("Корзина пуста.");return true;}
  const init={step:"size",index:0,items};
  if(session)await db(path,"PATCH",{checkout_state:init});else await db("order_sessions","POST",[{customer_telegram_id:chatId,prompt_message_id:-1,kind:"cart",checkout_state:init}]);
  return guidedCart(chatId,owner,null,{data:"gc:show"});
 }
 if(!state)return false;
 const input=message?.text?.trim()||"";
 if(action==="gc:cancel"||input==="❌ Отмена"||input==="/cancel"||input==="/start"){await db(path,"DELETE");await say("Оформление отменено. Корзина сохранена.",menu);return true;}
 if(action==="gc:show"){await show();return true;}
 if(action==="gc:back"||input==="🔙 Назад"){
  if(state.step==="size"){if(state.index>0){state.index--;state.step="color";}else{await db(path,"DELETE");await showCart(chatId);return true;}}
  else if(state.step==="color")state.step="size";
  else if(state.step==="name"){state.index=state.items.length-1;state.step="color";}
  else if(state.step==="phone")state.step="name";
  else if(state.step==="address")state.step="phone";
  else if(state.step==="review")state.step="address";
  await save();await show();return true;
 }
 if(action.startsWith("gc:pick:")&&["size","color"].includes(state.step)){
  const p=state.items[state.index],list=state.step==="size"?p.sizes:p.colors,vals=list.length?list:["Уточнить"],idx=Number(action.split(":")[2]);
  if(!Number.isInteger(idx)||!vals[idx])return true;
  if(state.step==="size"){p.size=vals[idx];state.step="color";}else{p.color=vals[idx];if(state.index+1<state.items.length){state.index++;state.step="size";}else state.step="name";}
  await save();await show();return true;
 }
 if(message&&state.step==="name"){if(input.length<2||input.length>100){await say("Введи имя и фамилию.");return true;}state.name=input;state.step="phone";await save();await show();return true;}
 if(message&&state.step==="phone"){const phone=message.contact?.user_id===message.from?.id?message.contact.phone_number:input;if(!/^\+?[0-9 ()-]{7,20}$/.test(phone||"")){await say("Введи корректный номер телефона.");return true;}state.phone=phone;state.step="address";await save();await show();return true;}
 if(message&&state.step==="address"){if(input.length<5||input.length>500){await say("Укажи полный адрес.");return true;}state.address=input;state.step="review";await save();await say("Проверь данные заказа.",{remove_keyboard:true});await show();return true;}
 if(action==="gc:confirm"&&state.step==="review"){
  for(const p of state.items){const current=(await db("products?id=eq."+p.id+"&status=eq.published&select=price_uzs,sizes,colors"))[0];if(!current||Number(current.price_uzs)!==p.price||(current.sizes?.length&&!current.sizes.includes(p.size))||(current.colors?.length&&!current.colors.includes(p.color))){await say("Товар или цена изменились. Отмени оформление и начни снова.");return true;}}
  const total=state.items.reduce((n,p)=>n+p.price*p.quantity,0);
  const claim=await db(path+"&checkout_state->>step=eq.review","PATCH",{checkout_state:{...state,step:"saving"}});
  if(!claim.length)return true;
  let order;
  try{
   order=(await db("orders","POST",[{customer_telegram_id:chatId,customer_name:state.name,customer_phone:state.phone,delivery_address:state.address,subtotal_uzs:total,delivery_fee_uzs:0,total_uzs:total,status:"awaiting_payment",payment_status:"unpaid"}]))[0];
   await db("order_items","POST",state.items.map(p=>({order_id:order.id,product_id:p.id,product_title:p.title,size:p.size==="Уточнить"?null:p.size,color:p.color==="Уточнить"?null:p.color,quantity:p.quantity,unit_price_uzs:p.price,line_total_uzs:p.price*p.quantity})));
  }catch(e){if(order?.id)await db("orders?id=eq."+order.id,"DELETE");await save();throw e;}
  await db(path,"DELETE");
  for(const p of state.items)await db("cart_items?id=eq."+p.cartId+"&customer_telegram_id=eq."+encodeURIComponent(chatId)+"&quantity=eq."+p.quantity,"DELETE");
  await say("✅ Заказ №"+order.order_number+" принят.\n\nМенеджер подтвердит наличие и стоимость доставки. Пока не переводи деньги.",menu);
  await telegram("sendMessage",{chat_id:owner,text:"📦 Новый заказ №"+order.order_number+"\n\n"+state.items.map(p=>p.title+" × "+p.quantity+" / "+p.size+" / "+p.color).join("\n")+"\n\n"+fmt(total)+" без доставки\n"+state.name+"\n"+state.phone+"\n"+state.address});
  return true;
 }
 if(message||action.startsWith("gc:")){await show();return true;}
 return false;
}
async function showCart(chatId){
          const cartRows = await db("cart_items?customer_telegram_id=eq." + encodeURIComponent(chatId) + "&order=id.asc&select=id,product_id,quantity");
          if (!Array.isArray(cartRows) || cartRows.length === 0) {
            await telegram("sendMessage", { chat_id: chatId, text: "Корзина пуста. Выбери товары: /catalog" });
          } else {
            let total = 0;
            const keyboard = [];
            const lines = [];
            for (const item of cartRows) {
              const found = await db("products?id=eq." + encodeURIComponent(item.product_id) + "&status=eq.published&select=id,title,price_uzs");
              const product = Array.isArray(found) ? found[0] : null;
              if (!product) continue;
              const lineTotal = Number(product.price_uzs) * Number(item.quantity);
              total += lineTotal;
              lines.push(product.title + " × " + item.quantity + " — " + lineTotal.toLocaleString("ru-RU") + " сум");
              keyboard.push([{text:"➖",callback_data:"cartminus:"+item.id},{text:product.title.slice(0,24)+" × "+item.quantity,callback_data:"cartshow:0"},{text:"➕",callback_data:"cartplus:"+item.id},{text:"🗑",callback_data:"remove:"+item.id}]);
            }
            if (lines.length === 0) {
              await telegram("sendMessage", { chat_id: chatId, text: "В корзине нет доступных товаров. Открой /catalog." });
            } else {
              keyboard.push([{ text: "💳 Перейти к оформлению", callback_data: "checkout:0" }]);
              await telegram("sendMessage", {
                chat_id: chatId,
                text: "🛍 ТВОЯ КОРЗИНА\n\n" + lines.join("\n") + "\n\n💰 Итого без доставки: " + total.toLocaleString("ru-RU") + " сум",
                reply_markup: { inline_keyboard: keyboard }
              });
            }
          }

}
async function sendPaymentOptions(chatId,orderNo,total){
  await telegram("sendMessage",{chat_id:chatId,text:"💳 Оплата заказа №"+orderNo+"\n\nСумма: "+Number(total).toLocaleString("ru-RU")+" сум\n\nВыбери карту для перевода. После оплаты отправь фото чека в ответ на сообщение с реквизитами.",reply_markup:{inline_keyboard:[[{text:"UZCARD",callback_data:"pay:uzcard:"+orderNo},{text:"HUMO",callback_data:"pay:humo:"+orderNo},{text:"VISA",callback_data:"pay:visa:"+orderNo}]]}});
}
async function sendCustomerCard(chatId,product,preview=false){
  const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const variants=v=>Array.isArray(v)?v.join(" · "):String(v||"");
  const copy=({1796000000001:"Выразительный объём и свободный силуэт. Основа многослойных образов.",1796000000002:"Чистые линии и расслабленная посадка. Легко сочетать с повседневным гардеробом.",1796000000003:"Винтажная эстетика для расслабленных городских образов."})[product.id]||String(product.description||"").split("Предзаказ:")[0].trim();
  const caption="<b>"+esc(product.title.toLocaleUpperCase("ru-RU"))+"</b>\n\n"+esc(copy.slice(0,250))+"\n\n🎨 Цвет — "+esc(variants(product.colors)||"уточняется")+"\n📐 Размеры — "+esc(variants(product.sizes)||"уточняются")+"\n💰 Цена — <b>"+Number(product.price_uzs).toLocaleString("ru-RU")+" сум</b>\n💳 Оплата только картой\n\n<i>　　　　𝐀𝐯𝐯𝐀\n　Dress Beyond Perception.</i>"+(preview?"\n\n<i>Предпросмотр · фото для примера</i>":"");
  const keyboard={inline_keyboard:[[{text:"🛍 Добавить в корзину",callback_data:preview?"previewnoop:0":"add:"+product.id}],[{text:"✨ Оформить предзаказ",callback_data:preview?"previewnoop:0":"order:"+product.id}]]};
  if(product.photo_file_id){
    try{await telegram("sendPhoto",{chat_id:chatId,photo:product.photo_file_id,caption,parse_mode:"HTML",reply_markup:keyboard});return;}catch(e){console.error("Product photo unavailable",product.id);}
  }
  await telegram("sendMessage",{chat_id:chatId,text:caption,parse_mode:"HTML",reply_markup:keyboard});
}
const TG = `https://api.telegram.org/bot${process.env.BOT_TOKEN}`;

async function telegram(method, data) {
  const response = await fetch(`${TG}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    throw new Error(`Telegram ${method} failed: ${result.description || response.statusText}`);
  }
  return result;
}

async function db(path, method = "GET", body) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const raw = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase request failed (${response.status}): ${raw}`);
  }
  return raw ? JSON.parse(raw) : [];
}


function makeAvvaPost(rawText) {
  const lines = String(rawText || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const labels = {
    color: /^(?:цвет|color)\s*[:—-]/i,
    fit: /^(?:посадка|фасон|fit)\s*[:—-]/i,
    sizes: /^(?:размеры|размер|sizes)\s*[:—-]/i,
    material: /^(?:материал|состав|material)\s*[:—-]/i,
    price: /^(?:цена|стоимость|price)\s*[:—-]/i,
    delivery: /^(?:доставка|delivery)\s*[:—-]/i
  };
  const numberedFields = { 2: "color", 3: "fit", 4: "sizes", 5: "material", 6: "price" };
  const values = {};
  const description = [];
  let title = "";
  for (const originalLine of lines) {
    const numbered = originalLine.match(/^\s*(\d+)[.)]\s*(.*)$/);
    const line = numbered ? numbered[2].trim() : originalLine;
    if (!line) continue;
    if (numbered && numbered[1] === "1") {
      title = line.replace(/^(?:название|товар|name)\s*[:—-]\s*/i, "").trim();
      continue;
    }
    if (numbered && numbered[1] === "7") {
      description.push(line.replace(/^(?:особенности|описание|features|description)\s*[:—-]\s*/i, "").trim());
      continue;
    }
    const numberedKey = numbered ? numberedFields[Number(numbered[1])] : null;
    const key = numberedKey || Object.keys(labels).find(name => labels[name].test(line));
    if (key) values[key] = line.replace(/^[^:—-]+[:—-]\s*/, "").trim();
    else if (!title && !/^(?:описание|товар)\s*[:—-]/i.test(line)) {
      title = line.replace(/^(?:описание|товар|название)\s*[:—-]\s*/i, "").trim();
    } else description.push(line);
  }
  const detail = description.join(" ");
  return [
    "AVvA® — NEW DROP", "",
    (title || "NEW DROP").toUpperCase(),
    detail ? "\n\n" + detail : "", "",
    "🎨 Цвет: " + (values.color || "уточняется"),
    "• Фасон: " + (values.fit || "уточняется"),
    "📏 Размеры: " + (values.sizes || "уточняются"),
    "🧵 Материал: " + (values.material || "уточняется"),
    "🏷 Цена: " + (values.price || "уточняется"),
    values.delivery ? "• Доставка: " + values.delivery : "",
    "", "Заказать: https://t.me/AvvA_store_bot",
    "Вопросы и связь: https://t.me/justavva", "",
    "　　　　𝐀𝐯𝐯𝐀\n　Dress Beyond Perception."
  ].filter(Boolean).join("\n");
}


function getPostField(text, label) {
  const match = String(text || "").match(new RegExp("^\\s*•\\s*" + label + "\\s*:\\s*(.+)$", "im"));
  return match ? match[1].trim() : "";
}

function productFromDraft(draft) {
  const text = String(draft.text || "");
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const title = lines.find((line, index) => index > 0 && !line.startsWith("•") && !/^(?:Заказать:|Вопросы и связь:|AVvA —)/i.test(line)) || "NEW DROP";
  const priceText = getPostField(text, "Цена");
  const digits = priceText.replace(/[^0-9]/g, "");
  const price = digits ? Number(digits) : 0;
  const sizesText = getPostField(text, "Размеры");
  const colorText = getPostField(text, "Цвет");
  return {
    source_draft_id: draft.id,
    title,
    description: text,
    photo_file_id: draft.photo_file_id || null,
    price_uzs: Number.isSafeInteger(price) ? price : 0,
    sizes: sizesText && !/уточн/i.test(sizesText) ? sizesText.split(/[\/,|;]/).map(v => v.trim()).filter(Boolean) : [],
    colors: colorText && !/уточн/i.test(colorText) ? colorText.split(/[\/,|;]/).map(v => v.trim()).filter(Boolean) : [],
    material: getPostField(text, "Материал") || null,
    fit: getPostField(text, "Фасон") || null,
    status: "draft"
  };
}

function orderField(text, label) {
  const match = String(text || "").match(new RegExp("^\\s*" + label + "\\s*:\\s*(.+)$", "im"));
  return match ? match[1].trim() : "";
}


function requiredEnv() {
  const names = [
    "BOT_TOKEN",
    "OWNER_CHAT_ID",
    "CHANNEL_ID",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "WEBHOOK_SECRET"
  ];
  const missing = names.filter(name => !process.env[name]);
  if (missing.length) throw new Error(`Missing environment variables: ${missing.join(", ")}`);
}


const profitNames=["🛍 Закупка","✈️ Доставка","🧾 Другие расходы","🏷 Цена продажи"];
const profitKeyboard={keyboard:[[...profitNames.slice(0,2).map(text=>({text}))],[...profitNames.slice(2).map(text=>({text}))],[{text:"📊 Рассчитать прибыль"}],[{text:"🔄 Сбросить"},{text:"🔙 Отмена"}]],resize_keyboard:true,is_persistent:true};
const mainKeyboard={keyboard:[[{text:"📊 Статистика"},{text:"📦 Заказы"}],[{text:"👕 Товары"},{text:"❌ Отмена"}],[{text:"💰 Расчёт прибыли"},{text:"👁 Вид клиента"}]],resize_keyboard:true,is_persistent:true};
async function profitMenu(chatId, values=[null,null,null,null]) {
 const fmt=n=>n===null?"не указано":n.toLocaleString("ru-RU")+" сум";
 await telegram("sendMessage",{chat_id:chatId,text:"💰 Расчёт прибыли AvvA\n\n"+profitNames.map((n,i)=>n+": "+fmt(values[i])).join("\n")+"\n\nВыбери параметр в нижнем меню.",reply_markup:profitKeyboard});
}
async function ownerProfitInput(chatId,message){
 const path="owner_calculator?chat_id=eq."+encodeURIComponent(chatId);
 const t=message.text||"";
 if(t==="/calc"){
   const existing=await db(path);
   if(existing.length)await db(path,"PATCH",{vals:[null,null,null,null],field:null});
   else await db("owner_calculator","POST",{chat_id:chatId,vals:[null,null,null,null],field:null});
   await profitMenu(chatId);return true;
 }
 const rows=await db(path);const session=rows[0];if(!session)return false;
 if(["🔙 Отмена","❌ Отмена","/cancel","/start","/help","/admin"].includes(t)){
   await db(path,"DELETE");await telegram("sendMessage",{chat_id:chatId,text:"🏠 Главное меню AvvA",reply_markup:mainKeyboard});return true;
 }
 const vals=session.vals;
 const field=profitNames.indexOf(t);
 if(field>=0){await db(path,"PATCH",{field});await telegram("sendMessage",{chat_id:chatId,text:profitNames[field]+"\n\nВведи сумму в сумах.",reply_markup:profitKeyboard});return true;}
 if(t==="🔄 Сбросить"){await db(path,"PATCH",{vals:[null,null,null,null],field:null});await profitMenu(chatId);return true;}
 if(t==="📊 Рассчитать прибыль"){
   if(vals.some(x=>x===null)||vals[3]<=0){await telegram("sendMessage",{chat_id:chatId,text:"Заполни все четыре суммы. Цена продажи должна быть больше нуля.",reply_markup:profitKeyboard});return true;}
   const total=vals[0]+vals[1]+vals[2],profit=vals[3]-total,fmt=x=>x.toLocaleString("ru-RU")+" сум";
   await telegram("sendMessage",{chat_id:chatId,text:"📊 Итог расчёта\n\n🧾 Себестоимость: "+fmt(total)+"\n🏷 Цена продажи: "+fmt(vals[3])+"\n💰 Прибыль: "+fmt(profit)+"\n📈 Маржа: "+(profit/vals[3]*100).toFixed(1)+"%",reply_markup:profitKeyboard});return true;
 }
 if(session.field!==null){
   const raw=t.replace(/\s/g,""),v=Number(raw);
   if(!/^\d{1,9}$/.test(raw)||(session.field===3&&v===0)){await telegram("sendMessage",{chat_id:chatId,text:"Введи корректную сумму цифрами.",reply_markup:profitKeyboard});return true;}
   vals[session.field]=v;await db(path,"PATCH",{vals,field:null});await profitMenu(chatId,vals);return true;
 }
 await telegram("sendMessage",{chat_id:chatId,text:"Выбери параметр в нижнем меню или нажми «Отмена».",reply_markup:profitKeyboard});return true;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(200).send("AvvA bot is running");
  }

  try {
    if (!process.env.BOT_TOKEN || !process.env.WEBHOOK_SECRET) {
      throw new Error("Missing BOT_TOKEN or WEBHOOK_SECRET");
    }

    if (
      req.headers["x-telegram-bot-api-secret-token"] !== process.env.WEBHOOK_SECRET
    ) {
      return res.status(401).send("Unauthorized");
    }

    const update = req.body || {};

    // Allow the owner to retrieve their Telegram chat ID before OWNER_CHAT_ID is configured.
    if (/^\/id(?:@\w+)?(?:\s|$)/i.test(update.message?.text || "")) {
      const chatId = String(update.message.chat.id);
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `Твой Chat ID: ${chatId}`
      });
      return res.status(200).send("OK");
    }

    requiredEnv();
    const owner = String(process.env.OWNER_CHAT_ID);
    const channel = process.env.CHANNEL_ID;

    if (update.message) {
      const message = update.message;
      const chatId = String(message.chat.id);
      const ownerMenu={"📊 Статистика":"/admin","📦 Заказы":"/orders","👕 Товары":"/products","❌ Отмена":"/cancel","💰 Расчёт прибыли":"/calc","📊 /admin":"/admin","📦 /orders":"/orders","👕 /products":"/products","✖️ /cancel":"/cancel","🧮 /calc":"/calc"};
      if(chatId===owner && message.chat.type==="private" && Object.prototype.hasOwnProperty.call(ownerMenu,message.text)) message.text=ownerMenu[message.text];
      if(chatId===owner && message.chat.type==="private" && await ownerProfitInput(chatId,message)) return res.status(200).send("OK");
      if(chatId===owner && message.chat.type==="private" && ["/preview","👁 Вид клиента"].includes(message.text)){
        const rows=await db("products?select=*&order=id.desc&limit=10");
        for(const p of rows.filter(p=>!/^\s*\//.test(p.title||""))) await sendCustomerCard(chatId,p,true);
        return res.status(200).send("OK");
      }
      const rawText = message.caption || message.text || '';
      const photo = message.photo?.[message.photo.length - 1]?.file_id || null;

      const receiptMarker=(message.reply_to_message?.text||"").match(/AVVA_PAYMENT_RECEIPT:([A-Za-z0-9_-]+)$/);
      if(chatId!==owner && message.chat.type==="private" && photo && receiptMarker && message.reply_to_message?.from?.is_bot){
        await telegram("sendPhoto",{chat_id:owner,photo,caption:"🧾 ЧЕК ОБ ОПЛАТЕ AVvA\nЗаказ №"+receiptMarker[1]+"\nПокупатель: "+(message.from?.username?"@"+message.from.username:chatId)+"\nTelegram ID: "+chatId});
        await telegram("sendMessage",{chat_id:chatId,text:"✅ Чек отправлен владельцу AvvA. Заказ будет отмечен оплаченным после проверки поступления денег."});
        await telegram("sendMessage",{chat_id:owner,text:"Проверь поступление денег по заказу №"+receiptMarker[1]+". Не подтверждай оплату только по скриншоту."});
        return res.status(200).send("OK");
      }
      const photoTarget=(message.reply_to_message?.text||"").match(/AVVA_PHOTO:(\d+)$/);
      if(chatId===owner && message.chat.type==="private" && photo && photoTarget && message.reply_to_message?.from?.is_bot){
        const updated=await db("products?id=eq."+photoTarget[1],"PATCH",{photo_file_id:photo});
        await telegram("sendMessage",{chat_id:chatId,text:updated.length?"✅ Фото товара обновлено. Открой «Товары».":"Товар не найден."});
        return res.status(200).send("OK");
      }
      const deepLink = (message.text || "").match(/^\/start(?:@\w+)?\s+product_(\d+)$/);
      if (deepLink) {
        const rows = await db("products?id=eq."+encodeURIComponent(deepLink[1])+"&status=eq.published&select=*");
        const p = rows[0];
        if (!p) {
          await telegram("sendMessage",{chat_id:chatId,text:"Товар недоступен. Открой /catalog."});
        } else {
          const caption = p.title+"\n\n"+Number(p.price_uzs).toLocaleString("ru-RU")+" сум\nРазмеры: "+((p.sizes||[]).join(" / ")||"уточняются")+"\nЦвет: "+((p.colors||[]).join(" / ")||"уточняется");
          const reply_markup={inline_keyboard:[[{text:"В корзину",callback_data:"add:"+p.id},{text:"Заказать",callback_data:"order:"+p.id}]]};
          if(p.photo_file_id) await telegram("sendPhoto",{chat_id:chatId,photo:p.photo_file_id,caption:caption.slice(0,1024),reply_markup});
          else await telegram("sendMessage",{chat_id:chatId,text:caption,reply_markup});
        }
        return res.status(200).send("OK");
      }

      if(chatId!==owner && message.chat.type==="private" && await guidedCart(chatId,owner,message,null))return res.status(200).send("OK");
      if (chatId !== owner) {
        const menuMap={"✨ Новинки":"/catalog","🛒 Корзина":"/cart","📦 Мои заказы":"/orders"};
        if(menuMap[message.text]) message.text=menuMap[message.text];
        if(["🏷 Предложения","📏 Размерная сетка","💬 Поддержка"].includes(message.text)){
          const copy={"🏷 Предложения":"AvvA / OFFERS\n\nПодтверждённых акций пока нет.","📏 Размерная сетка":"AvvA / FIT\n\nРазмеры зависят от модели. Напиши нам, чтобы подобрать посадку: https://t.me/justavva","💬 Поддержка":"AvvA / CARE\n\nВопросы о товаре, предзаказе и доставке: https://t.me/justavva"};
          await telegram("sendMessage",{chat_id:chatId,text:copy[message.text]});
          return res.status(200).send("OK");
        }
        if (message.text === "/start" || message.text === "/help") {
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "　　　　𝐀𝐯𝐯𝐀\n　Dress Beyond Perception.\n\nОдежда, которая продолжает твой характер.\n\nОткрой коллекцию и найди свой силуэт.",
            reply_markup: { keyboard: [[{text:"🛍 Каталог коллекций",web_app:{url:"https://avva-telegram-store.vercel.app"}}],[{text:"✨ Новинки"},{text:"🏷 Предложения"}],[{text:"📦 Мои заказы"},{text:"🤍 Избранное",web_app:{url:"https://avva-telegram-store.vercel.app/?view=favorites"}}],[{text:"📏 Размерная сетка"},{text:"💬 Поддержка"}],[{text:"🛒 Корзина"}]], resize_keyboard:true, is_persistent:true }
          });
          return res.status(200).send("OK");
        }

        if (/^\/catalog(?:@\w+)?(?:\s|$)/i.test(message.text || "")) {
          const products = await db("products?status=eq.published&price_uzs=gt.0&order=created_at.desc&limit=20&select=id,title,price_uzs");
          if (!Array.isArray(products) || products.length === 0) {
            await telegram("sendMessage", { chat_id: chatId, text: "AvvA / COLLECTION\n\nПервая коллекция готовится к запуску. Следи за новинками в нашем канале.", reply_markup:{inline_keyboard:[[{text:"Канал AvvA",url:"https://t.me/streetwearandclassic"}],[{text:"Связаться с нами",url:"https://t.me/justavva"}]]} });
          } else {
            const keyboard = products.map(product => [{
              text: product.title.slice(0, 55) + " — " + Number(product.price_uzs).toLocaleString("ru-RU") + " сум",
              callback_data: "product:" + product.id
            }]);
            await telegram("sendMessage", {
              chat_id: chatId,
              text: "AvvA / COLLECTION\n\nВыбери модель, чтобы посмотреть характеристики и оформить предзаказ.",
              reply_markup: { inline_keyboard: keyboard }
            });
          }
          return res.status(200).send("OK");
        }

        if (/^\/cart(?:@\w+)?(?:\s|$)/i.test(message.text || "")) {
          await showCart(chatId);
          return res.status(200).send("OK");
        }

        if (/^\/orders(?:@\w+)?(?:\s|$)/i.test(message.text || "")) {
          const orders = await db("orders?customer_telegram_id=eq." + encodeURIComponent(chatId) + "&order=created_at.desc&limit=10&select=order_number,status,payment_status,total_uzs");
          if (!Array.isArray(orders) || orders.length === 0) {
            await telegram("sendMessage", { chat_id: chatId, text: "У тебя пока нет заказов." });
          } else {
            const labels = { awaiting_payment: "Ожидает подтверждения", paid: "Оплачен", processing: "В обработке", shipped: "Отправлен", delivered: "Доставлен", cancelled: "Отменён", refunded: "Возврат", payment_failed: "Ошибка оплаты" };
            const summary = orders.map(o => "№" + o.order_number + " — " + (labels[o.status] || o.status) + " — " + Number(o.total_uzs).toLocaleString("ru-RU") + " сум").join("\n");
            await telegram("sendMessage", { chat_id: chatId, text: "ТВОИ ЗАКАЗЫ AVvA\n\n" + summary });
          }
          return res.status(200).send("OK");
        }

        const orderSessionRows = message.reply_to_message?.from?.is_bot ? await db("order_sessions?customer_telegram_id=eq."+encodeURIComponent(chatId)+"&prompt_message_id=eq."+encodeURIComponent(message.reply_to_message.message_id)+"&select=*") : [];
        const orderSession = Array.isArray(orderSessionRows) ? orderSessionRows[0] : null;
        if (orderSession?.kind === "cart") {
          const name = orderField(rawText, "Имя");
          const phone = orderField(rawText, "Телефон");
          const address = orderField(rawText, "Адрес");
          const note = orderField(rawText, "Комментарий");
          if (!name || !phone || !address || !/^\+?[0-9()\-\s]{7,20}$/.test(phone)) {
            await telegram("sendMessage", {
              chat_id: chatId,
              text: "Не получилось прочитать данные. Ответь на сообщение в формате:\nИмя: ...\nТелефон: +998...\nАдрес: ...\nКомментарий: размеры и цвета по товарам (если нужно)"
            });
            return res.status(200).send("OK");
          }
          const cartRows = await db("cart_items?customer_telegram_id=eq." + encodeURIComponent(chatId) + "&order=id.asc&select=id,product_id,quantity");
          const orderItems = [];
          for (const item of (Array.isArray(cartRows) ? cartRows : [])) {
            const found = await db("products?id=eq." + encodeURIComponent(item.product_id) + "&status=eq.published&select=id,title,price_uzs");
            const product = Array.isArray(found) ? found[0] : null;
            if (!product) continue;
            const quantity = Number(item.quantity);
            const unitPrice = Number(product.price_uzs);
            orderItems.push({
              product_id: product.id,
              product_title: product.title,
              size: null,
              color: null,
              quantity,
              unit_price_uzs: unitPrice,
              line_total_uzs: unitPrice * quantity
            });
          }
          if (orderItems.length === 0) {
            await telegram("sendMessage", { chat_id: chatId, text: "В корзине больше нет доступных товаров. Открой /catalog." });
            return res.status(200).send("OK");
          }
          const total = orderItems.reduce((sum, item) => sum + item.line_total_uzs, 0);
          const savedOrder = await db("orders", "POST", [{
            customer_telegram_id: chatId,
            customer_username: message.from?.username || null,
            customer_name: name,
            customer_phone: phone,
            delivery_address: address,
            delivery_note: note || null,
            subtotal_uzs: total,
            delivery_fee_uzs: 0,
            total_uzs: total,
            status: "awaiting_payment",
            payment_status: "unpaid"
          }]);
          const order = Array.isArray(savedOrder) ? savedOrder[0] : null;
          if (!order?.id) throw new Error("Cart order was not saved.");
          try {
            await db("order_items", "POST", orderItems.map(item => ({ ...item, order_id: order.id })));
          } catch (itemError) {
            await db("orders?id=eq." + encodeURIComponent(order.id), "DELETE");
            throw itemError;
          }
          await db("cart_items?customer_telegram_id=eq." + encodeURIComponent(chatId), "DELETE");
          await db("order_sessions?customer_telegram_id=eq."+encodeURIComponent(chatId)+"&prompt_message_id=eq."+encodeURIComponent(message.reply_to_message.message_id),"DELETE");
          const orderNo = order.order_number || order.id;
          const itemSummary = orderItems.map(item => item.product_title + " × " + item.quantity).join("\n");
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Заявка AVvA №" + orderNo + " принята!\n\n" + itemSummary + "\n\nИтого без доставки: " + total.toLocaleString("ru-RU") + " сум\nДоставку и варианты товаров подтвердим отдельно."
          });
          await sendPaymentOptions(chatId,orderNo,total);
          await telegram("sendMessage", {
            chat_id: owner,
            text: "НОВЫЙ ЗАКАЗ AVvA №" + orderNo + "\n\n" + itemSummary + "\nСумма: " + total.toLocaleString("ru-RU") + " сум\n\nИмя: " + name + "\nТелефон: " + phone + "\nАдрес: " + address + "\nКомментарий: " + (note || "нет") + "\nПокупатель: " + (message.from?.username ? "@" + message.from.username : chatId)
          });
          return res.status(200).send("OK");
        }

        if (orderSession?.kind === "product" && orderSession.product_id) {
          const productId = String(orderSession.product_id);
          const name = orderField(rawText, "Имя");
          const phone = orderField(rawText, "Телефон");
          const address = orderField(rawText, "Адрес");
          const size = orderSession.selected_size || orderField(rawText, "Размер");
          const color = orderSession.selected_color || orderField(rawText, "Цвет");
          const quantity = Math.max(1, Math.min(20, Number(orderSession.quantity || orderField(rawText, "Количество") || 1)));
          if (!name || !phone || !address || !/^\+?[0-9()\-\s]{7,20}$/.test(phone) || !Number.isInteger(quantity)) {
            await telegram("sendMessage", {
              chat_id: chatId,
              text: "Не получилось прочитать данные. Ответь на сообщение с оформлением заказа в таком формате:\nИмя: ...\nТелефон: +998...\nАдрес: ...\nРазмер: ...\nЦвет: ...\nКоличество: 1"
            });
            return res.status(200).send("OK");
          }
          const found = await db("products?id=eq." + encodeURIComponent(productId) + "&status=eq.published&select=*");
          const product = Array.isArray(found) ? found[0] : null;
          if (!product) {
            await telegram("sendMessage", { chat_id: chatId, text: "Этот товар больше недоступен. Открой /catalog, чтобы выбрать другой." });
            return res.status(200).send("OK");
          }
          if ((product.sizes || []).length && !(product.sizes || []).some(v => String(v).trim().toLowerCase() === String(size||"").trim().toLowerCase()) || (product.colors || []).length && !(product.colors || []).some(v => String(v).trim().toLowerCase() === String(color||"").trim().toLowerCase())) {
            await telegram("sendMessage", {chat_id:chatId,text:"Выбери доступный размер и цвет: "+(product.sizes||[]).join(" / ")+"; "+(product.colors||[]).join(" / ")+". Ответь повторно на исходное сообщение оформления заказа."});
            return res.status(200).send("OK");
          }
          const unitPrice = Number(product.price_uzs) || 0;
          if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0) {
            await telegram("sendMessage",{chat_id:chatId,text:"Цена уточняется. Свяжись с менеджером: https://t.me/justavva"});
            return res.status(200).send("OK");
          }
          const total = unitPrice * quantity;
          const savedOrder = await db("orders", "POST", [{
            customer_telegram_id: chatId,
            customer_username: message.from?.username || null,
            customer_name: name,
            customer_phone: phone,
            delivery_address: address,
            delivery_note: null,
            subtotal_uzs: total,
            delivery_fee_uzs: 0,
            total_uzs: total,
            status: "awaiting_payment",
            payment_status: "unpaid"
          }]);
          const order = Array.isArray(savedOrder) ? savedOrder[0] : null;
          if (!order?.id) throw new Error("Order was not saved.");
          try {
            await db("order_items", "POST", [{
              order_id: order.id,
              product_id: product.id,
              product_title: product.title,
              size: size || null,
              color: color || null,
              quantity,
              unit_price_uzs: unitPrice,
              line_total_uzs: total
            }]);
          } catch (itemError) {
            await db("orders?id=eq." + encodeURIComponent(order.id), "DELETE");
            throw itemError;
          }
          const orderNo = order.order_number || order.id;
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Заявка AVvA №" + orderNo + " принята!\n\n" + product.title + "\nКоличество: " + quantity + "\nСумма товара: " + total.toLocaleString("ru-RU") + " сум\n📦 Доставка: согласуем отдельно."
          });
          await telegram("sendMessage", {
            chat_id: owner,
            text: "НОВЫЙ ЗАКАЗ AVvA №" + orderNo + "\n\nТовар: " + product.title + "\nРазмер: " + (size || "не указан") + "\nЦвет: " + (color || "не указан") + "\nКоличество: " + quantity + "\nСумма товара: " + total.toLocaleString("ru-RU") + " сум\n\nИмя: " + name + "\nТелефон: " + phone + "\nАдрес: " + address + "\nПокупатель: " + (message.from?.username ? "@" + message.from.username : chatId)
          });
          return res.status(200).send("OK");
        }

        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Чтобы посмотреть товары, отправь /catalog."
        });
        return res.status(200).send("OK");
      }

      if (/^\/orders(?:@\w+)?(?:\s|$)/i.test(message.text || "")) {
        const orders = await db("orders?order=created_at.desc&limit=10&select=order_number,customer_name,customer_phone,total_uzs,status");
        if (!Array.isArray(orders) || orders.length === 0) {
          await telegram("sendMessage", { chat_id: chatId, text: "Заказов пока нет." });
        } else {
          const summary = orders.map(o => "№" + o.order_number + " | " + o.customer_name + " | " + o.customer_phone + " | " + Number(o.total_uzs).toLocaleString("ru-RU") + " сум | " + o.status).join("\n");
          await telegram("sendMessage", { chat_id: chatId, text: "ПОСЛЕДНИЕ ЗАКАЗЫ AVvA\n\n" + summary + "\n\nСтатус: /orderstatus НОМЕР delivered" });
        }
        return res.status(200).send("OK");
      }

      if (message.text === "/admin") {
        const [products,orders,drafts] = await Promise.all([
          db("products?select=id,status,price_uzs"),
          db("orders?select=id,status,total_uzs,payment_status"),
          db("drafts?status=eq.draft&select=id")
        ]);
        const paid = orders.filter(o=>o.payment_status==="paid" && o.status!=="cancelled").reduce((n,o)=>n+Number(o.total_uzs||0),0);
        await telegram("sendMessage",{chat_id:chatId,text:"📊 AvvA — Статистика магазина\n\n👕 Товаров в каталоге: "+products.filter(p=>p.status==="published").length+"\n📝 Черновиков: "+drafts.length+"\n📦 Заказов: "+orders.length+"\n💳 Оплаченные заказы: "+paid.toLocaleString("ru-RU")+" сум\n\n📸 Отправь фото, чтобы добавить товар.",reply_markup:{keyboard:[[{text:"📊 Статистика"},{text:"📦 Заказы"}],[{text:"👕 Товары"},{text:"❌ Отмена"}],[{text:"💰 Расчёт прибыли"},{text:"👁 Вид клиента"}]],resize_keyboard:true,is_persistent:true}});
        return res.status(200).send("OK");
      }
      if (message.text === "/products") {
        const products=await db("products?select=*&order=id.desc&limit=30");
        const valid=products.filter(p=>!/^\s*\//.test(p.title||""));
        await telegram("sendMessage",{chat_id:chatId,text:"👕 AvvA — Коллекция\n\nМоделей: "+valid.length+"\nВыбери карточку для просмотра."});
        for(const p of valid.slice(0,10)){
          const caption="AvvA / COLLECTION\n\n"+p.title+"\n\n🏷 "+(Number(p.price_uzs)>0?Number(p.price_uzs).toLocaleString("ru-RU")+" сум":"Цена уточняется")+"\n📏 Размеры: "+((p.sizes||[]).join(" / ")||"уточняются")+"\n🎨 Цвета: "+((p.colors||[]).join(" / ")||"уточняются")+"\n"+(p.status==="published"?"🟢 В каталоге":"📝 Черновик")+"\n\n"+(p.photo_file_id?"":"📷 Фото ещё не добавлено.\n")+"　　　　𝐀𝐯𝐯𝐀\n　Dress Beyond Perception.";
          const reply_markup={inline_keyboard:[[{text:"📷 Добавить фото",callback_data:"ownerphoto:"+p.id}]]};
          if(p.photo_file_id) await telegram("sendPhoto",{chat_id:chatId,photo:p.photo_file_id,caption:caption.slice(0,1024),reply_markup});
          else await telegram("sendMessage",{chat_id:chatId,text:caption,reply_markup});
        }
        return res.status(200).send("OK");
      }
      if (message.text === "/cancel") {
        await db("drafts?owner_chat_id=eq."+encodeURIComponent(owner)+"&status=eq.draft&text=like."+encodeURIComponent("__AWAITING_PRODUCT_DETAILS__%"),"PATCH",{status:"rejected"});
        await telegram("sendMessage",{chat_id:chatId,text:"Незавершённый ввод товара отменён. Можно отправить новое фото."});
        return res.status(200).send("OK");
      }

      const profitReply=(message.reply_to_message?.text||"").match(/AVVA_CALC:([0-3]):((?:-|\d{1,9})(?:,(?:-|\d{1,9})){3})$/);
      if(chatId===owner && message.chat.type==="private" && message.reply_to_message?.from?.is_bot && profitReply && !rawText.startsWith("/")){
        const v=Number(rawText.replace(/\s/g,""));
        if(!/^\d+$/.test(rawText.replace(/\s/g,""))||!Number.isSafeInteger(v)||v>999999999||(+profitReply[1]===3&&v===0)){
          await telegram("sendMessage",{chat_id:chatId,text:"Укажи целую сумму от 0 до 999 999 999 сум (цена продажи больше нуля). Ответь на исходный запрос."});
        }else{
          const values=profitReply[2].split(",").map(x=>x==="-"?null:Number(x));values[+profitReply[1]]=v;await profitMenu(chatId,values);
        }
        return res.status(200).send("OK");
      }
      const calc = (message.text||"").match(/^\/calc\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/);
      if(calc){
        const [cost,shipping,other,price]=calc.slice(1).map(Number);
        const total=cost+shipping+other;
        if(!Number.isSafeInteger(total)||!Number.isSafeInteger(price)||price<=0){await telegram("sendMessage",{chat_id:chatId,text:"Укажи корректные суммы в сумах."});return res.status(200).send("OK");}
        const fmt=n=>n.toLocaleString("ru-RU")+" сум";
        await telegram("sendMessage",{chat_id:chatId,text:"💰 Расчёт прибыли AvvA\n\n🛍 Закупка: "+fmt(cost)+"\nДоставка: "+fmt(shipping)+"\nПрочие расходы: "+fmt(other)+"\n🧾 Себестоимость: "+fmt(total)+"\nЦена: "+fmt(price)+"\n💰 Расчётная прибыль: "+fmt(price-total)+"\n📈 Маржа: "+((price-total)/price*100).toFixed(1)+"%\n\nНалоги и комиссии учитывай в прочих расходах."});
        return res.status(200).send("OK");
      }
      if(message.text==="/calc"){await profitMenu(chatId);return res.status(200).send("OK");}
      const hide=(message.text||"").match(/^\/hide\s+(\d+)$/);
      if(hide){
        const rows=await db("products?id=eq."+hide[1]+"&status=eq.published","PATCH",{status:"draft"});
        await telegram("sendMessage",{chat_id:chatId,text:rows.length?"Товар скрыт из витрины. Публикация в канале не удалена.":"Опубликованный товар не найден."});
        return res.status(200).send("OK");
      }
      if (chatId === owner && message.chat?.type === "private" && (message.text === "/branding" || /^\/avatar(?:_channel|_bot)?$/.test(message.caption||""))) {
        if(message.text==="/branding"){
          await telegram("sendMessage",{chat_id:chatId,text:"AvvA / IDENTITY\n\nОтправь квадратное фото с подписью /avatar_channel для канала или /avatar_bot для бота. /avatar — для обоих."});
        } else {
          const photo=message.photo?.at(-1)?.file_id;
          if(!photo){await telegram("sendMessage",{chat_id:chatId,text:"Отправь изображение как фото с нужной подписью."});return res.status(200).send("OK");}
          const results=[];
          if(message.caption!=="/avatar_bot"){
            try{await telegram("setChatPhoto",{chat_id:process.env.CHANNEL_ID,photo});results.push("Канал: аватарка обновлена.");}catch(e){results.push("Канал: Telegram отклонил изменение.");}
          }
          if(message.caption!=="/avatar_channel"){
            try{await telegram("setMyProfilePhoto",{photo:{type:"static",photo}});results.push("Бот: аватарка обновлена.");}catch(e){results.push("Бот: Telegram отклонил изменение. Используй BotFather.");}
          }
          await telegram("sendMessage",{chat_id:chatId,text:results.join("\n")});
        }
        return res.status(200).send("OK");
      }
      if(chatId===owner && message.chat?.type==="private" && message.text==="/style"){
        const changes=[
          ["Описание бота","setMyDescription",{description:"AvvA — Wear your identity. Мужская одежда в эстетике Minimal / Street. Открой коллекцию, выбери свой силуэт и оформи предзаказ."}],
          ["Краткое описание","setMyShortDescription",{short_description:"AvvA / Wear your identity. Мужская одежда · Предзаказ · Узбекистан."}],
          ["Описание канала","setChatDescription",{chat_id:process.env.CHANNEL_ID,description:"AvvA — Wear your identity.\nМужская одежда. Minimal / Street.\nПредзаказ · Узбекистан\nSTORE — @AvvA_store_bot\nCONTACT — @justavva"}],
          ["Меню покупателей","setMyCommands",{commands:[{command:"start",description:"Главное меню"},{command:"catalog",description:"Коллекция AvvA"},{command:"cart",description:"Корзина"},{command:"orders",description:"Мои заказы"}]}],
          ["Меню владельца","setMyCommands",{scope:{type:"chat",chat_id:Number(owner)},commands:[{command:"admin",description:"Панель управления"},{command:"products",description:"Ассортимент"},{command:"orders",description:"Заказы"},{command:"calc",description:"Себестоимость и маржа"},{command:"cancel",description:"Отменить ввод"},{command:"branding",description:"Аватарки"},{command:"style",description:"Обновить оформление"}]}]
        ];
        const report=[];
        for(const [label,method,data] of changes){try{await telegram(method,data);report.push("✓ "+label);}catch(e){report.push("Не обновлено: "+label);}}
        await telegram("sendMessage",{chat_id:chatId,text:"AvvA / IDENTITY\n\n"+report.join("\n")});
        return res.status(200).send("OK");
      }
      if(chatId===owner && message.chat?.type==="private" && message.text==="/channel"){
        await telegram("sendMessage",{chat_id:chatId,text:"AvvA / CHANNEL\n\nWear your identity.\n\nМужская одежда — Minimal / Streetwear.\nСвободный силуэт. Свой характер.\n\nКоллекции по предзаказу.\nЗаказы: @AvvA_store_bot\nСвязь: @justavva",reply_markup:{inline_keyboard:[[{text:"Открыть канал",url:"https://t.me/streetwearandclassic"}],[{text:"Открыть коллекцию",url:"https://t.me/AvvA_store_bot"}]]}});
        await telegram("sendMessage",{chat_id:chatId,text:"Это предпросмотр приветственного поста. Отправь фото с подписью /channel_banner для предпросмотра. Публикация только после твоего подтверждения."});
        return res.status(200).send("OK");
      }
      if(chatId===owner && message.chat?.type==="private" && message.caption==="/channel_banner" && message.photo?.length){
        await telegram("sendPhoto",{chat_id:chatId,photo:message.photo.at(-1).file_id,caption:"AvvA / IDENTITY\n\nWear your identity.\n\nМужская одежда. Minimal / Streetwear.\nКоллекции по предзаказу.\n\nЗаказы: https://t.me/AvvA_store_bot\nСвязь: https://t.me/justavva",reply_markup:{inline_keyboard:[[{text:"Опубликовать и закрепить",callback_data:"brandpin"},{text:"Отмена",callback_data:"brandcancel"}]]}});
        return res.status(200).send("OK");
      }
      const statusMatch = (message.text || "").match(/^\/orderstatus\s+(\d+)\s+(awaiting_payment|paid|processing|shipped|delivered|cancelled|refunded|payment_failed)$/i);
      if (statusMatch) {
        const orderNo = statusMatch[1];
        const status = statusMatch[2].toLowerCase();
        const found = await db("orders?order_number=eq." + encodeURIComponent(orderNo) + "&select=id,customer_telegram_id,order_number");
        const order = Array.isArray(found) ? found[0] : null;
        if (!order) {
          await telegram("sendMessage", { chat_id: chatId, text: "Заказ с таким номером не найден." });
        } else {
          const patch = { status, updated_at: new Date().toISOString() };
          if (status === "paid") patch.payment_status = "paid";
          if (status === "refunded") patch.payment_status = "refunded";
          if (status === "payment_failed") patch.payment_status = "failed";
          await db("orders?id=eq." + encodeURIComponent(order.id), "PATCH", patch);
          const labels = { awaiting_payment: "Ожидает подтверждения", paid: "Оплачен", processing: "В обработке", shipped: "Отправлен", delivered: "Доставлен", cancelled: "Отменён", refunded: "Возврат", payment_failed: "Ошибка оплаты" };
          await telegram("sendMessage", { chat_id: order.customer_telegram_id, text: "Статус твоего заказа AVvA №" + order.order_number + ": " + labels[status] + "." });
          await telegram("sendMessage", { chat_id: chatId, text: "Статус заказа №" + order.order_number + " обновлён." });
        }
        return res.status(200).send("OK");
      }

      if (/^\/setprice\s+(\d+)\s+([\d\s.,]+)/i.test(message.text || "")) {
        const priceCommand = message.text.match(/^\/setprice\s+(\d+)\s+([\d\s.,]+)/i);
        const price = Number(priceCommand[2].replace(/[^0-9]/g, ""));
        if (!Number.isSafeInteger(price) || price <= 0) {
          await telegram("sendMessage", { chat_id: chatId, text: "Укажи цену числом: /setprice ID 250000" });
        } else {
          const updated = await db("products?id=eq." + encodeURIComponent(priceCommand[1]) + "&select=id", "PATCH", { price_uzs: price, status: "published" });
          if (!Array.isArray(updated) || updated.length === 0) {
            await telegram("sendMessage", { chat_id: chatId, text: "Товар с таким ID не найден." });
          } else {
            await telegram("sendMessage", { chat_id: chatId, text: "Цена сохранена. Товар добавлен в каталог." });
          }
        }
        return res.status(200).send("OK");
      }

      if (message.text === '/start' || message.text === '/help') {
        await telegram('sendMessage', {
          chat_id: chatId,
          text: '✦ AvvA — управление магазином.\n\nПанель владельца: /admin\n\nОтправь фото товара — я задам вопросы о товаре, соберу описание и пришлю предпросмотр. Также можно отправить готовое описание текстом.',
          reply_markup:{keyboard:[[{text:"📊 Статистика"},{text:"📦 Заказы"}],[{text:"👕 Товары"},{text:"❌ Отмена"}],[{text:"💰 Расчёт прибыли"},{text:"👁 Вид клиента"}]],resize_keyboard:true,is_persistent:true}
        });
        return res.status(200).send('OK');
      }

      if (/^\s*\//.test(rawText)) {
        const cmd=rawText.trim().split(/\s+/)[0].split("@")[0].toLowerCase();
        const help={"/channel_banner":"Прикрепи фото баннера и напиши /channel_banner в подписи к этому фото, не отдельным сообщением.","/setprice":"Формат: /setprice ID ЦЕНА. Например: /setprice 2 250000.","/avatar":"Прикрепи фото с подписью /avatar.","/avatar_bot":"Прикрепи фото с подписью /avatar_bot.","/avatar_channel":"Прикрепи фото с подписью /avatar_channel."};
        await telegram("sendMessage",{chat_id:chatId,text:help[cmd]||"Неизвестная команда или неверный формат. Открой /admin. Черновик не изменён."});
        return res.status(200).send("OK");
      }

      if (!rawText && !photo) {
        await telegram('sendMessage', { chat_id: chatId, text: 'Отправь фото товара или готовое описание текстом.' });
        return res.status(200).send('OK');
      }

      // Photo starts a guided product-details conversation in the owner's private chat.
      if (photo) {
        const saved = await db('drafts', 'POST', [{
          owner_chat_id: chatId,
          text: '__AWAITING_PRODUCT_DETAILS__' + (rawText ? '\n' + rawText : ''),
          photo_file_id: photo,
          status: 'draft'
        }]);
        const draft = Array.isArray(saved) ? saved[0] : null;
        if (!draft?.id) throw new Error('Supabase did not return the pending draft.');
        await telegram('sendMessage', {
          chat_id: chatId,
          text: 'Фото получил! Заполни данные одним сообщением (можно просто по номерам):\n\n1. Название товара\n2. Цвет\n3. Фасон / посадка\n4. Размеры\n5. Материал\n6. Цена\n7. Особенности или описание\n\nЕсли чего-то не знаешь — напиши «не знаю». Я не буду придумывать характеристики.'
        });
        return res.status(200).send('OK');
      }

      // Complete the newest pending photo draft when the owner replies with details.
      const pending = await db(
        `drafts?owner_chat_id=eq.${encodeURIComponent(owner)}&status=eq.draft&text=like.${encodeURIComponent('__AWAITING_PRODUCT_DETAILS__%')}&order=id.desc&limit=1&select=*`
      );
      const pendingDraft = Array.isArray(pending) ? pending[0] : null;
      if (pendingDraft) {
        const previousCaption = String(pendingDraft.text || '').split('\n').slice(1).join('\n').trim();
        const combinedDetails = [previousCaption, rawText].filter(Boolean).join('\n');
        const formatted = makeAvvaPost(combinedDetails);
        await db(`drafts?id=eq.${encodeURIComponent(pendingDraft.id)}&status=eq.draft`, 'PATCH', { text: formatted });
        const previewText = `ПРЕДПРОСМОТР AVvA\n\n${formatted}\n\nОпубликовать?`;
        const keyboard = { inline_keyboard: [[
          { text: 'Опубликовать', callback_data: `publish:${pendingDraft.id}` },
          { text: 'Отклонить', callback_data: `reject:${pendingDraft.id}` }
        ]] };
        if (!pendingDraft.photo_file_id) {
          await telegram('sendMessage', { chat_id: chatId, text: previewText.slice(0, 4000), reply_markup: keyboard });
          return res.status(200).send('OK');
        }
        await telegram('sendPhoto', {
          chat_id: chatId,
          photo: pendingDraft.photo_file_id,
          caption: previewText.length <= 1024 ? previewText : `${previewText.slice(0, 980)}…\nПолный текст отправлю отдельным сообщением.`,
          reply_markup: keyboard
        });
        if (previewText.length > 1024) await telegram('sendMessage', { chat_id: chatId, text: formatted });
        return res.status(200).send('OK');
      }

      // Text-only product submissions also enter the guided details flow.
      // Do not create a preview full of "уточняется" before asking the owner.
      const saved = await db('drafts', 'POST', [{
        owner_chat_id: chatId,
        text: '__AWAITING_PRODUCT_DETAILS__\n' + rawText,
        photo_file_id: null,
        status: 'draft'
      }]);
      const draft = Array.isArray(saved) ? saved[0] : null;
      if (!draft?.id) throw new Error('Supabase did not return the pending draft.');
      await telegram('sendMessage', {
        chat_id: chatId,
        text: 'Принял товар: ' + (rawText || 'без названия') + '\n\nТеперь пришли данные одним сообщением:\n\n1. Название товара\n2. Цвет\n3. Фасон / посадка\n4. Размеры\n5. Материал\n6. Цена\n7. Особенности или описание\n\nЕсли чего-то не знаешь — напиши «не знаю». После ответа я отправлю готовый предпросмотр в этот личный чат. В канал ничего не попадёт без твоего нажатия «Опубликовать».'
      });
    }
    if (update.callback_query) {
      const query = update.callback_query;
      const chatId = String(query.message?.chat?.id || "");

      const [action, id] = String(query.data || "").split(":");
      if(action==="pc"){
        if(chatId!==owner||String(query.from?.id)!==owner||query.message?.chat?.type!=="private"){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Нет доступа"});return res.status(200).send("OK");}
        const state=String(query.data).split(":")[2]||"";
        const n=Number(id);
        if(n===5){await telegram("answerCallbackQuery",{callback_query_id:query.id});await profitMenu(chatId);}
        else if(n===6){await telegram("answerCallbackQuery",{callback_query_id:query.id});await telegram("sendMessage",{chat_id:chatId,text:"AvvA — Главное меню",reply_markup:{keyboard:[[{text:"📊 Статистика"},{text:"📦 Заказы"}],[{text:"👕 Товары"},{text:"❌ Отмена"}],[{text:"💰 Расчёт прибыли"},{text:"👁 Вид клиента"}]],resize_keyboard:true,is_persistent:true}});}
        else if(/^(?:-|\d{1,9})(?:,(?:-|\d{1,9})){3}$/.test(state)&&/^[0-4]$/.test(id)){
          const values=state.split(",").map(x=>x==="-"?null:Number(x));
          if(n===4&&(values.some(x=>x===null)||values[3]<=0)){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Заполни все четыре суммы",show_alert:true});return res.status(200).send("OK");}
          await telegram("answerCallbackQuery",{callback_query_id:query.id});
          if(n<4){await telegram("sendMessage",{chat_id:chatId,text:"Введи сумму в сумах: "+["Закупка","Доставка","Другие расходы","Цена продажи"][n]+"\n\nAVVA_CALC:"+n+":"+state,reply_markup:{force_reply:true,input_field_placeholder:"Например, 100000"}});}
          else {const total=values[0]+values[1]+values[2],profit=values[3]-total;const fmt=x=>x.toLocaleString("ru-RU")+" сум";await telegram("sendMessage",{chat_id:chatId,text:"📊 Итог расчёта\n\n🧾 Себестоимость: "+fmt(total)+"\n🏷 Цена продажи: "+fmt(values[3])+"\n💰 Прибыль: "+fmt(profit)+"\n📈 Маржа: "+(profit/values[3]*100).toFixed(1)+"%"});await profitMenu(chatId,values);}
        }else await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Открой калькулятор заново"});
        return res.status(200).send("OK");
      }
      if(action==="brandpin"||action==="brandcancel"){
        if(chatId!==owner||String(query.from?.id)!==owner||query.message?.chat?.type!=="private"){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Нет доступа"});return res.status(200).send("OK");}
        await telegram("editMessageReplyMarkup",{chat_id:chatId,message_id:query.message.message_id,reply_markup:{inline_keyboard:[]}});
        await telegram("answerCallbackQuery",{callback_query_id:query.id});
        if(action==="brandpin"){
          try{
            const sent=await telegram("sendPhoto",{chat_id:process.env.CHANNEL_ID,photo:query.message.photo.at(-1).file_id,caption:query.message.caption,reply_markup:{inline_keyboard:[[{text:"Коллекция AvvA",url:"https://t.me/AvvA_store_bot"}]]}});
            try{await telegram("pinChatMessage",{chat_id:process.env.CHANNEL_ID,message_id:sent.result.message_id,disable_notification:true});await telegram("sendMessage",{chat_id:chatId,text:"Баннер опубликован и закреплён."});}catch(e){await telegram("sendMessage",{chat_id:chatId,text:"Баннер опубликован, но закрепление не удалось. Не публикуй повторно."});}
          }catch(e){await telegram("sendMessage",{chat_id:chatId,text:"Публикация не подтверждена. Проверь канал перед повторной попыткой."});}
        }
        return res.status(200).send("OK");
      }


      if (action === "add" && /^\d+$/.test(id || "")) {
        const found = await db("products?id=eq." + encodeURIComponent(id) + "&status=eq.published&select=id");
        const product = Array.isArray(found) ? found[0] : null;
        if (!product) {
          await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Товар недоступен." });
          return res.status(200).send("OK");
        }
        const existing = await db("cart_items?customer_telegram_id=eq." + encodeURIComponent(chatId) + "&product_id=eq." + encodeURIComponent(id) + "&select=id,quantity");
        const current = Array.isArray(existing) ? existing[0] : null;
        if (current) {
          await db("cart_items?id=eq." + encodeURIComponent(current.id), "PATCH", { quantity: Math.min(20, Number(current.quantity) + 1), updated_at: new Date().toISOString() });
        } else {
          await db("cart_items", "POST", [{ customer_telegram_id: chatId, product_id: product.id, quantity: 1 }]);
        }
        await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Добавлено в корзину" });
        await telegram("sendMessage", { chat_id: chatId, text: "✓ Товар добавлен в корзину.", reply_markup:{inline_keyboard:[[{text:"🛒 Открыть корзину",callback_data:"cartshow:0"}]]} });
        return res.status(200).send("OK");
      }

      if (["cartminus","cartplus","cartshow"].includes(action)) {
        if(action!=="cartshow" && /^\d+$/.test(id||"")){
          const path="cart_items?id=eq."+encodeURIComponent(id)+"&customer_telegram_id=eq."+encodeURIComponent(chatId);
          const rows=await db(path);
          if(rows[0]){
            const qty=Number(rows[0].quantity)+(action==="cartplus"?1:-1);
            if(qty<=0)await db(path,"DELETE");
            else await db(path,"PATCH",{quantity:Math.min(20,qty),updated_at:new Date().toISOString()});
          }
        }
        await telegram("answerCallbackQuery",{callback_query_id:query.id});
        await showCart(chatId);
        return res.status(200).send("OK");
      }
      if (action === "remove" && /^\d+$/.test(id || "")) {
        await db("cart_items?id=eq." + encodeURIComponent(id) + "&customer_telegram_id=eq." + encodeURIComponent(chatId), "DELETE");
        await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Удалено из корзины" });
        await showCart(chatId);
        return res.status(200).send("OK");
      }

      if(action==="pay"){
        const parts=String(query.data||"").split(":");
        const method=parts[1],orderNo=parts[2];
        const cards={uzcard:process.env.UZCARD_NUMBER,humo:process.env.HUMO_NUMBER,visa:process.env.VISA_NUMBER};
        const labels={uzcard:"UZCARD",humo:"HUMO",visa:"VISA"};
        const number=cards[method];
        if(!number||!/^\d{16}$/.test(String(number))){
          await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Этот способ оплаты пока недоступен.",show_alert:true});
          return res.status(200).send("OK");
        }
        await telegram("answerCallbackQuery",{callback_query_id:query.id});
        await telegram("sendMessage",{chat_id:chatId,text:"💳 "+labels[method]+"\n\nРеквизиты для перевода:\n"+String(number).replace(/(\d{4})(?=\d)/g,"$1 ")+"\n\nСумма заказа указана в предыдущем сообщении. После перевода отправь фото чека ответом на это сообщение.\n\nAVVA_PAYMENT_RECEIPT:"+orderNo,reply_markup:{force_reply:true,selective:true}});
        return res.status(200).send("OK");
      }

      if((action==="checkout"||action==="gc")&&query.message?.chat?.type==="private"&&String(query.from?.id)===chatId&&chatId!==owner){await telegram("answerCallbackQuery",{callback_query_id:query.id});await guidedCart(chatId,owner,null,query);return res.status(200).send("OK");}

      if(["size","color","qty"].includes(action) && /^\d+$/.test(id||"")){
        const rows=await db("order_sessions?id=eq."+encodeURIComponent(id)+"&customer_telegram_id=eq."+encodeURIComponent(chatId)+"&select=*");
        const session=Array.isArray(rows)?rows[0]:null;
        if(!session){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Сессия оформления истекла."});return res.status(200).send("OK");}
        const found=await db("products?id=eq."+encodeURIComponent(session.product_id)+"&status=eq.published&select=id,title,price_uzs,sizes,colors");
        const p=Array.isArray(found)?found[0]:null;
        if(!p){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Товар недоступен."});return res.status(200).send("OK");}
        const idx=Number(String(query.data).split(":")[2]);
        if(action==="size"){
          const vals=Array.isArray(p.sizes)&&p.sizes.length?p.sizes:["Уточнить у менеджера"];
          if(!Number.isInteger(idx)||!vals[idx]){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Выбери размер кнопкой."});return res.status(200).send("OK");}
          await db("order_sessions?id=eq."+id,"PATCH",{selected_size:String(vals[idx])});
          const colors=Array.isArray(p.colors)&&p.colors.length?p.colors:["Уточнить у менеджера"];
          await telegram("editMessageText",{chat_id:chatId,message_id:query.message.message_id,text:"🛍 ОФОРМЛЕНИЕ ЗАКАЗА\n\n<b>"+p.title+"</b>\nРазмер: "+vals[idx]+"\n\n<b>Шаг 2 из 3 · Выбери цвет</b>",parse_mode:"HTML",reply_markup:{inline_keyboard:colors.map((v,n)=>[{text:String(v),callback_data:"color:"+id+":"+n}]).concat([[{text:"✕ Отменить",callback_data:"cancelcheckout:"+id}]])}});
        }else if(action==="color"){
          const vals=Array.isArray(p.colors)&&p.colors.length?p.colors:["Уточнить у менеджера"];
          if(!Number.isInteger(idx)||!vals[idx]){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Выбери цвет кнопкой."});return res.status(200).send("OK");}
          await db("order_sessions?id=eq."+id,"PATCH",{selected_color:String(vals[idx])});
          await telegram("editMessageText",{chat_id:chatId,message_id:query.message.message_id,text:"🛍 ОФОРМЛЕНИЕ ЗАКАЗА\n\n<b>"+p.title+"</b>\nРазмер: "+session.selected_size+"\nЦвет: "+vals[idx]+"\n\n<b>Шаг 3 из 3 · Выбери количество</b>",parse_mode:"HTML",reply_markup:{inline_keyboard:[[1,2,3,4,5].map(n=>({text:String(n),callback_data:"qty:"+id+":"+n})) ,[{text:"✕ Отменить",callback_data:"cancelcheckout:"+id}]]}});
        }else{
          const qty=Number(String(query.data).split(":")[2]);
          if(!Number.isInteger(qty)||qty<1||qty>5){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Некорректное количество."});return res.status(200).send("OK");}
          await db("order_sessions?id=eq."+id,"PATCH",{quantity:qty});
          const prompt="🛍 <b>ПОСЛЕДНИЙ ШАГ</b>\n\n"+p.title+"\nРазмер: "+session.selected_size+"\nЦвет: "+session.selected_color+"\nКоличество: "+qty+"\nСумма товара: "+(Number(p.price_uzs)*qty).toLocaleString("ru-RU")+" сум\n\nОтправь одним сообщением:\n👤 Имя и фамилия: ...\n📱 Телефон: ...\n📍 Адрес доставки: ...";
          const sent=await telegram("sendMessage",{chat_id:chatId,text:prompt,parse_mode:"HTML",reply_markup:{force_reply:true,selective:true}});
          await db("order_sessions?id=eq."+id,"PATCH",{prompt_message_id:sent.result.message_id});
          await telegram("sendMessage",{chat_id:chatId,text:"Управление заказом:",reply_markup:{inline_keyboard:[[{text:"✕ Отменить оформление",callback_data:"cancelcheckout:"+id}]]}});
        }
        await telegram("answerCallbackQuery",{callback_query_id:query.id});return res.status(200).send("OK");
      }
      if(action==="cancelcheckout" && /^\d+$/.test(id||"")){
        await db("order_sessions?id=eq."+encodeURIComponent(id)+"&customer_telegram_id=eq."+encodeURIComponent(chatId),"DELETE");
        await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Оформление отменено."});
        await telegram("sendMessage",{chat_id:chatId,text:"Оформление отменено. Товары остались в корзине."});
        return res.status(200).send("OK");
      }
      if(action==="ownerphoto" && chatId===owner && /^\d+$/.test(id||"")){
        await telegram("sendMessage",{chat_id:chatId,text:"📷 Ответь на это сообщение оригинальной фотографией товара.\nAVVA_PHOTO:"+id,reply_markup:{force_reply:true}});
        await telegram("answerCallbackQuery",{callback_query_id:query.id});
        return res.status(200).send("OK");
      }
      if(action==="previewnoop" && chatId===owner){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Демонстрация: заказ не создаётся."});return res.status(200).send("OK");}
      if (action === "product" && /^\d+$/.test(id || "")) {
        const rows = await db("products?id=eq." + encodeURIComponent(id) + "&status=eq.published&select=*");
        const product = Array.isArray(rows) ? rows[0] : null;
        if (!product) {
          await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Товар недоступен." });
          return res.status(200).send("OK");
        }
        await sendCustomerCard(chatId,product);
        await telegram("answerCallbackQuery", { callback_query_id: query.id });
        return res.status(200).send("OK");
      }

      if (action === "order" && /^\d+$/.test(id || "")) {
        const rows = await db("products?id=eq." + encodeURIComponent(id) + "&status=eq.published&select=id,title,price_uzs,sizes,colors");
        const product = Array.isArray(rows) ? rows[0] : null;
        if (!product) {
          await telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Товар недоступен." });
          return res.status(200).send("OK");
        }
        const sessionRows = await db("order_sessions","POST",[{customer_telegram_id:chatId,prompt_message_id:0,kind:"product",product_id:product.id}]);
        const session = Array.isArray(sessionRows) ? sessionRows[0] : null;
        if(!session?.id) throw new Error("Could not create checkout session");
        const sizes = Array.isArray(product.sizes)&&product.sizes.length?product.sizes:["Уточнить у менеджера"];
        const colors = Array.isArray(product.colors)&&product.colors.length?product.colors:["Уточнить у менеджера"];
        const sizeMessage=await telegram("sendMessage",{chat_id:chatId,text:"🛍 ОФОРМЛЕНИЕ ЗАКАЗА\n\n<b>"+product.title+"</b>\n"+Number(product.price_uzs).toLocaleString("ru-RU")+" сум\n\n<b>Шаг 1 из 3 · Выбери размер</b>",parse_mode:"HTML",reply_markup:{inline_keyboard:sizes.map((v,n)=>[{text:String(v),callback_data:"size:"+session.id+":"+n}]).concat([[{text:"✕ Отменить",callback_data:"cancelcheckout:"+session.id}]])}});
        await db("order_sessions?id=eq."+session.id,"PATCH",{prompt_message_id:sizeMessage.result.message_id});
        await telegram("answerCallbackQuery",{callback_query_id:query.id}); return res.status(200).send("OK");
        await telegram("answerCallbackQuery", { callback_query_id: query.id });
        return res.status(200).send("OK");
      }

      if (chatId !== owner) {
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Доступ запрещён."
        });
        return res.status(200).send("OK");
      }

      if (!["publish", "reject"].includes(action) || !/^\d+$/.test(id || "")) {
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Некорректная команда."
        });
        return res.status(200).send("OK");
      }

      const rows = await db(
        `drafts?id=eq.${encodeURIComponent(id)}&owner_chat_id=eq.${encodeURIComponent(owner)}&status=eq.draft&select=*`
      );
      const draft = Array.isArray(rows) ? rows[0] : null;

      if (!draft) {
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Черновик уже обработан."
        });
        return res.status(200).send("OK");
      }

      if (action === "reject") {
        await db(`drafts?id=eq.${encodeURIComponent(id)}&status=eq.draft`, "PATCH", {
          status: "rejected"
        });
        await telegram("answerCallbackQuery", {
          callback_query_id: query.id,
          text: "Отклонено"
        });
        await telegram("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: query.message.message_id,
          reply_markup: { inline_keyboard: [] }
        });
        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Черновик отклонён. В канал ничего не отправлено."
        });
      }

      if (action === "publish") {
        if (/^__AWAITING_PRODUCT_DETAILS__|(?:^|\n)\s*\/(?:setprice|channel_banner|avatar|cancel|admin)\b/i.test(draft.text||"")) { await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Некорректный черновик. Создай новый.",show_alert:true}); return res.status(200).send("OK"); }
        const claimed = await db(
          `drafts?id=eq.${encodeURIComponent(id)}&status=eq.draft&select=id`,
          "PATCH",
          { status: "publishing" }
        );
        if (!Array.isArray(claimed) || claimed.length === 0) {
          await telegram("answerCallbackQuery", {
            callback_query_id: query.id,
            text: "Этот черновик уже обрабатывается."
          });
          return res.status(200).send("OK");
        }

        try {
          const productData = productFromDraft(draft);
          const existingProduct = await db("products?source_draft_id=eq." + encodeURIComponent(draft.id) + "&select=id");
          let productRow = Array.isArray(existingProduct) ? existingProduct[0] : null;
          if (!productRow) {
            const insertedProduct = await db("products", "POST", [productData]);
            productRow = Array.isArray(insertedProduct) ? insertedProduct[0] : null;
          }
          if (!productRow?.id) throw new Error("Product record could not be created.");

          if (draft.photo_file_id) {
            await telegram("sendPhoto", {
              chat_id: channel,
              photo: draft.photo_file_id,
              ...(draft.text && draft.text.length <= 1024 ? { caption: draft.text } : {})
            });
            if (draft.text && draft.text.length > 1024) {
              await telegram("sendMessage", { chat_id: channel, text: draft.text });
            }
          } else {
            await telegram("sendMessage", {
              chat_id: channel,
              text: draft.text || ""
            });
          }

          await db(`drafts?id=eq.${encodeURIComponent(id)}&status=eq.publishing`, "PATCH", {
            status: "published",
            published_at: new Date().toISOString()
          });
          await db("products?id=eq." + encodeURIComponent(productRow.id), "PATCH", {
            status: productData.price_uzs > 0 ? "published" : "draft"
          });
          await telegram("answerCallbackQuery", {
            callback_query_id: query.id,
            text: "Опубликовано!"
          });
          await telegram("sendMessage", {
            chat_id: chatId,
            text: productData.price_uzs > 0
              ? "Публикация размещена. Товар добавлен в каталог (ID: " + productRow.id + ")."
              : "Публикация размещена. Черновик товара сохранён (ID: " + productRow.id + "). Чтобы добавить его в каталог, укажи цену: /setprice " + productRow.id + " 250000"
          });
        } catch (publishError) {
          await db(`drafts?id=eq.${encodeURIComponent(id)}&status=eq.publishing`, "PATCH", {
            status: "failed"
          });
          await telegram("answerCallbackQuery", {
            callback_query_id: query.id,
            text: "Не удалось опубликовать."
          });
          await telegram("sendMessage", {
            chat_id: chatId,
            text: "Ошибка публикации. Черновик помечен как failed. Проверь права бота в канале и логи."
          });
          throw publishError;
        }

        await telegram("editMessageReplyMarkup", {
          chat_id: chatId,
          message_id: query.message.message_id,
          reply_markup: { inline_keyboard: [] }
        });
      }
    }

    return res.status(200).send("OK");
  } catch (error) {
    console.error("AvvA webhook error:", error);
    return res.status(500).send("Webhook processing failed");
  }
}
