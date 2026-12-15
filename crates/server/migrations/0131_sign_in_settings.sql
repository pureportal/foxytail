INSERT INTO auth_settings(id,registration,passkey,password,email_code,email_link,pureportal)
SELECT true,'closed',true,true,true,true,false
WHERE EXISTS(SELECT 1 FROM users)
ON CONFLICT (id) DO NOTHING;
