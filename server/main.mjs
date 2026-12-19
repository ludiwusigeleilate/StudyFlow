import http from 'node:http';
import pg from 'pg';
import nodemailer from 'nodemailer';
import {readConfig} from './config.mjs';
import {createHandler} from './app.mjs';
async function start(){
if(!process.env.DATABASE_URL)throw Error('DATABASE_URL missing');
const config=readConfig();
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:8,connectionTimeoutMillis:5000,idleTimeoutMillis:30000});
pool.on('error',()=>console.error('StudyFlow PostgreSQL connection failed'));
const transport=config.smtpReady?nodemailer.createTransport({host:process.env.SMTP_HOST,port:Number(process.env.SMTP_PORT||465),secure:process.env.SMTP_SECURE!=='false',requireTLS:process.env.SMTP_SECURE==='false',auth:{user:process.env.SMTP_USER,pass:process.env.SMTP_PASSWORD},connectionTimeout:10000,socketTimeout:15000}):null;
if(transport&&!process.env.SMTP_FROM)throw Error('配置 SMTP 时必须填写 SMTP_FROM');
await pool.query('SELECT id FROM public.studyflow_server_users LIMIT 0');
const server=http.createServer({requestTimeout:30000,headersTimeout:10000,maxHeaderSize:16384},createHandler({pool,config,sendMail:mail=>transport.sendMail({...mail,from:process.env.SMTP_FROM})}));
server.listen(config.port,config.host,()=>console.log(`StudyFlow server listening on ${config.host}:${config.port}`));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.close(async()=>{await pool.end();process.exit(0);});setTimeout(()=>process.exit(1),10000).unref();});

}
start().catch(()=>{console.error('StudyFlow 启动失败，请检查服务器环境文件、数据库连通性和建表状态。');process.exit(1);});
