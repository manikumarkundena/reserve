-- Run manually in a separate sandbox, never against live records.
CREATE DATABASE IF NOT EXISTS reserve_lab;
USE reserve_lab;
CREATE TABLE Demo (id INT PRIMARY KEY, label VARCHAR(50) NOT NULL);
ALTER TABLE Demo ADD COLUMN amount DECIMAL(8,2) DEFAULT 0;
INSERT INTO Demo VALUES (1,'Deposit',100),(2,'Refund',50);
START TRANSACTION;
UPDATE Demo SET amount=200 WHERE id=1;
SAVEPOINT before_delete;
DELETE FROM Demo WHERE id=2;
ROLLBACK TO SAVEPOINT before_delete;
COMMIT;
SELECT * FROM Demo;
START TRANSACTION;
DELETE FROM Demo;
ROLLBACK;
CREATE INDEX ix_amount ON Demo(amount);
EXPLAIN SELECT * FROM Demo WHERE amount=100;
-- DCL: run as administrator, substitute a secure password.
-- CREATE USER 'reserve_reader'@'localhost' IDENTIFIED BY 'replace-me';
-- GRANT SELECT ON reserve_lab.* TO 'reserve_reader'@'localhost';
-- REVOKE SELECT ON reserve_lab.* FROM 'reserve_reader'@'localhost';
DROP TABLE Demo;
