import fs from 'node:fs/promises';
import pg from 'pg';
if(!process.env.DATABASE_URL)throw Error('请先在服务器环境文件设置 DATABASE_URL');
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000});
try{await pool.query(await fs.readFile(new URL('./schema.sql',import.meta.url),'utf8'));console.log('StudyFlow PostgreSQL schema ready');}finally{await pool.end();}
