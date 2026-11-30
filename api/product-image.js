export default async function handler(req,res){
 if(req.method!=="GET")return res.status(405).end();
 const id=String(req.query.id||"");
 if(!/^\d+$/.test(id))return res.status(400).end();
 try{
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const r=await fetch(process.env.SUPABASE_URL+"/rest/v1/products?id=eq."+id+"&status=eq.published&select=photo_file_id",{headers:{apikey:key,Authorization:"Bearer "+key}});
 if(!r.ok)return res.status(503).end();
 const rows=await r.json();const file=rows[0]?.photo_file_id;
 if(!file)return res.status(404).end();
 const base="https://api.telegram.org/";
 const f=await fetch(base+"bot"+process.env.BOT_TOKEN+"/getFile?file_id="+encodeURIComponent(file));
 const info=await f.json();const path=info.result?.file_path;
 if(!info.ok||!path)return res.status(404).end();
 const img=await fetch(base+"file/bot"+process.env.BOT_TOKEN+"/"+path);
 if(!img.ok)return res.status(502).end();
 const bytes=Buffer.from(await img.arrayBuffer());
 if(bytes.length>4000000)return res.status(413).end();
 res.setHeader("Content-Type","image/jpeg");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Cache-Control","public, max-age=300");
 return res.status(200).send(bytes);
 }catch{return res.status(503).end();}
}