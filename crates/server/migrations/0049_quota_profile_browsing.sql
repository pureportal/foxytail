CREATE INDEX profiles_account_name_id ON profiles(account_id, lower(name), id);
CREATE INDEX accounts_lower_username_id ON accounts(lower(username), id);
