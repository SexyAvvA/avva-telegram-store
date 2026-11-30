import { guidedCheckout, notifyNext } from "../lib/checkout.js";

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
async function sendCustomerCard(chatId,product,preview=false){
  const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  const variants=v=>Array.isArray(v)?v.join(" · "):String(v||"");
  const copy=({1796000000001:"Выразительный объём и свободный силуэт. Основа многослойных образов.",1796000000002:"Чистые линии и расслабленная посадка. Легко сочетать с повседневным гардеробом.",1796000000003:"Винтажная эстетика для расслабленных городских образов."})[product.id]||String(product.description||"").split("Предзаказ:")[0].trim();
  const caption="<b>"+esc(product.title.toLocaleUpperCase("ru-RU"))+"</b>\n\n"+esc(copy.slice(0,250))+"\n\n🎨 Цвет — "+esc(variants(product.colors)||"уточняется")+"\n📐 Размеры — "+esc(variants(product.sizes)||"уточняются")+"\n💰 Цена — <b>"+Number(product.price_uzs).toLocaleString("ru-RU")+" сум</b>\nОплата после подтверждения наличия и доставки\n\n<i>　　　　𝐀𝐯𝐯𝐀\n　Dress Beyond Perception.</i>"+(preview?"\n\n<i>Предпросмотр · фото для примера</i>":"");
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
    signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    const error=new Error("Telegram request failed");error.status=result.error_code||response.status;error.retryAfter=result.parameters?.retry_after||0;throw error;
  }
  return result;
}

async function db(path, method = "GET", body) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const response = await fetch(`${process.env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    signal: AbortSignal.timeout(5000),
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
    const error=new Error("Supabase request failed");error.status=response.status;throw error;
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
  if(req.method==="GET" && process.env.CRON_SECRET && req.headers.authorization==="Bearer "+process.env.CRON_SECRET){
    try{requiredEnv();const start=Date.now();let processed=0;while(processed<5&&Date.now()-start<15000){if(!await notifyNext(db,telegram,String(process.env.OWNER_CHAT_ID)))break;processed++;}return res.status(200).json({processed});}
    catch{console.error("Notification cron failed");return res.status(500).send("Retry failed");}
  }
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
      if(message.chat.type!=="private"||String(message.from?.id)!==chatId)return res.status(200).send("OK");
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
      if(chatId!==owner && photo && receiptMarker){await telegram("sendMessage",{chat_id:chatId,text:"Перед отправкой чека свяжись с менеджером и подтверди итоговую сумму."});return res.status(200).send("OK");}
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

      if(chatId!==owner && await guidedCheckout({db,telegram,showCart},chatId,owner,message,null))return res.status(200).send("OK");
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

        if(message.reply_to_message?.from?.is_bot && message.reply_to_message?.text?.includes("ОФОРМЛЕНИЕ")){await telegram("sendMessage",{chat_id:chatId,text:"Оформление обновилось. Открой товар заново через /catalog."});return res.status(200).send("OK");}

        await telegram("sendMessage", {
          chat_id: chatId,
          text: "Чтобы посмотреть товары, отправь /catalog."
        });
        return res.status(200).send("OK");
      }

      if(message.text==="/retry_notify"){try{await db("notification_outbox?status=eq.failed","PATCH",{status:"pending",attempts:0,next_attempt_at:new Date().toISOString(),lease_until:null});await notifyNext(db,telegram,owner);await telegram("sendMessage",{chat_id:chatId,text:"Очередь уведомлений проверена. Заказы доступны в /orders."});}catch{await telegram("sendMessage",{chat_id:chatId,text:"Очередь недоступна. Проверь технические логи."});}return res.status(200).send("OK");}
      if (/^\/orders(?:@\w+)?(?:\s|$)/i.test(message.text || "")) {
        try{await notifyNext(db,telegram,owner);}catch{console.error("Notification retry deferred");}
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
          text: "Фото получил! Ответь на это сообщение: 1. Название 2. Цвет 3. Посадка 4. Размеры 5. Материал 6. Цена 7. Особенности. Если чего-то не знаешь — напиши «не знаю».\n\nAVVA_DETAILS:"+draft.id,reply_markup:{force_reply:true,selective:true}
        });
        return res.status(200).send('OK');
      }

      const marker=(message.reply_to_message?.text||"").match(/AVVA_DETAILS:(\d+)$/);
      const pending=marker&&message.reply_to_message?.from?.is_bot?await db("drafts?id=eq."+marker[1]+"&owner_chat_id=eq."+encodeURIComponent(owner)+"&status=eq.draft&text=like."+encodeURIComponent("__AWAITING_PRODUCT_DETAILS__%")):[];
      const pendingDraft=pending[0];
      if(marker&&!pendingDraft){await telegram("sendMessage",{chat_id:chatId,text:"Этот черновик уже обработан. Отправь новое фото или описание."});return res.status(200).send("OK");}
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
        text: "Принял описание. Ответь на это сообщение: 1. Название 2. Цвет 3. Посадка 4. Размеры 5. Материал 6. Цена 7. Особенности. Неизвестные данные не придумываем.\n\nAVVA_DETAILS:"+draft.id, reply_markup:{force_reply:true,selective:true}
      });
    }
    if (update.callback_query) {
      const query = update.callback_query;
      const chatId = String(query.message?.chat?.id || "");
      if(query.message?.chat?.type!=="private"||String(query.from?.id)!==chatId){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Открой личный чат с ботом."});return res.status(200).send("OK");}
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

      if(action==="pay"){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Оплата только после подтверждения наличия и доставки менеджером.",show_alert:true});return res.status(200).send("OK");}
      if((action==="checkout"||action==="gc")&&chatId!==owner){await telegram("answerCallbackQuery",{callback_query_id:query.id});await guidedCheckout({db,telegram,showCart},chatId,owner,null,query);return res.status(200).send("OK");}
      if(["size","color","qty","cancelcheckout"].includes(action)){await telegram("answerCallbackQuery",{callback_query_id:query.id,text:"Старое оформление. Открой товар заново.",show_alert:true});return res.status(200).send("OK");}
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

      if(action==="order" && /^\d+$/.test(id||"")){await telegram("answerCallbackQuery",{callback_query_id:query.id});if(chatId!==owner)await guidedCheckout({db,telegram,showCart},chatId,owner,null,query);return res.status(200).send("OK");}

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
    console.error("AvvA webhook processing failed", error?.status || "INTERNAL");
    return res.status(500).send("Webhook processing failed");
  }
}
