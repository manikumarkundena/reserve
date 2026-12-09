-- Run once as a MySQL Administrator (root) in MySQL Workbench or MySQL CLI
-- if log_bin_trust_function_creators is OFF and triggers cannot be created by reserve_app.
SET GLOBAL log_bin_trust_function_creators = 1;

USE tableledger;

DROP TRIGGER IF EXISTS CreateCustomerProfile;
DROP TRIGGER IF EXISTS ValidateTableAssignment;
DROP TRIGGER IF EXISTS ValidateReservationUpdate;
DROP TRIGGER IF EXISTS AuditReservationStatus;

DELIMITER $$

CREATE TRIGGER CreateCustomerProfile
AFTER INSERT ON Customer
FOR EACH ROW
BEGIN
    INSERT IGNORE INTO CustomerProfile (customer_id) VALUES (NEW.id);
END$$

CREATE TRIGGER ValidateTableAssignment
BEFORE INSERT ON TableAssignment
FOR EACH ROW
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM Reservation r
        JOIN DiningTable t ON t.restaurant_id = r.restaurant_id
        WHERE r.id = NEW.reservation_id
          AND t.id = NEW.table_id
          AND t.status = 'Active'
          AND t.capacity >= r.party_size
          AND r.status = 'Pending'
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Invalid table, maintenance status, capacity mismatch, or non-pending reservation';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM TableAssignment a
        JOIN Reservation r ON r.id = a.reservation_id
        JOIN Reservation n ON n.id = NEW.reservation_id
        WHERE a.table_id = NEW.table_id
          AND r.status IN ('Confirmed', 'Seated')
          AND r.start_time < n.end_time
          AND r.end_time > n.start_time
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Table conflict: overlapping active reservation exists for this time interval';
    END IF;
END$$

CREATE TRIGGER ValidateReservationUpdate
BEFORE UPDATE ON Reservation
FOR EACH ROW
BEGIN
    IF NEW.start_time <> OLD.start_time
       OR NEW.end_time <> OLD.end_time
       OR NEW.party_size <> OLD.party_size
       OR NEW.restaurant_id <> OLD.restaurant_id THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cancel and rebook to change scheduling or restaurant';
    END IF;

    IF NEW.status = 'Confirmed' AND NOT EXISTS (
        SELECT 1 FROM TableAssignment WHERE reservation_id = NEW.id
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Table assignment required before confirming reservation';
    END IF;

    IF NEW.status <> OLD.status AND NOT (
        (OLD.status = 'Pending' AND NEW.status IN ('Confirmed', 'Cancelled'))
        OR (OLD.status = 'Confirmed' AND NEW.status IN ('Seated', 'Completed', 'Cancelled', 'No-show'))
        OR (OLD.status = 'Seated' AND NEW.status IN ('Completed', 'No-show'))
    ) THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Invalid reservation status transition';
    END IF;
END$$

CREATE TRIGGER AuditReservationStatus
AFTER UPDATE ON Reservation
FOR EACH ROW
BEGIN
    IF NEW.status <> OLD.status THEN
        INSERT INTO ReservationAudit (reservation_id, change_no, old_status, new_status)
        SELECT NEW.id, COALESCE(MAX(change_no), 0) + 1, OLD.status, NEW.status
        FROM ReservationAudit
        WHERE reservation_id = NEW.id;
    END IF;
END$$

DELIMITER ;
