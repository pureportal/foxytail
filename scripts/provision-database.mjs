import {config} from 'dotenv';
import pg from 'pg';
config({quiet:true});
const name=process.env.DB_NAME;
if(!name||!/^[a-z][a-z0-9_]{0,62}$/.test(name))throw new Error('Invalid database name');
const client=new pg.Client({host:process.env.DB_HOST,port:Number(process.env.DB_PORT??5432),database:'postgres',user:process.env.DB_USERNAME,password:process.env.DB_PASSWORD});
await client.connect();try{
  const existing=await client.query('SELECT 1 FROM pg_database WHERE datname=$1',[name]);
  if(existing.rowCount===0){await client.query(`CREATE DATABASE "${name}"`);console.log('Database created.');}else console.log('Database exists.');
}finally{await client.end();}
