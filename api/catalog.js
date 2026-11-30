export default async function handler(req,res){
 if(req.method!=="GET")return res.status(405).end();
 try{
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const r=await fetch(process.env.SUPABASE_URL+"/rest/v1/products?status=eq.published&price_uzs=gt.0&select=id,title,price_uzs,sizes,colors,material,fit&order=created_at.desc&limit=100",{headers:{apikey:key,Authorization:"Bearer "+key}});
 if(!r.ok)throw Error("Catalog unavailable");
 res.setHeader("Cache-Control","public, max-age=30");
 return res.status(200).json(await r.json());
 }catch{return res.status(503).json({error:"Catalog unavailable"});}
}