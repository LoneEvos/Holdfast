-- 1 once the word test has linked this version to a delivery. Versions with no link get a finished case instead.
alter table notice_versions add column related integer;
