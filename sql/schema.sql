-- Reservé — Restaurant Reservation & Dining Intelligence
-- MySQL 8.0 Physical Schema (Database: tableledger)
-- Safe for fresh initialization; for existing databases use sql/migrate.py

CREATE DATABASE IF NOT EXISTS tableledger;
USE tableledger;

-- 1. Strong Entity: Restaurant
CREATE TABLE IF NOT EXISTS Restaurant (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    location VARCHAR(100) NOT NULL,
    cuisine VARCHAR(60) NOT NULL DEFAULT 'Contemporary Indian',
    phone VARCHAR(30),
    opening_time TIME NOT NULL DEFAULT '11:00:00',
    closing_time TIME NOT NULL DEFAULT '23:00:00',
    UNIQUE KEY uq_restaurant_name_loc (name, location)
);

-- 2. Strong Entity (with Alternate Key): DiningTable
CREATE TABLE IF NOT EXISTS DiningTable (
    id INT PRIMARY KEY AUTO_INCREMENT,
    restaurant_id INT NOT NULL,
    table_number INT NOT NULL,
    capacity INT NOT NULL CHECK (capacity > 0),
    shape ENUM('Round', 'Square', 'Rectangle', 'Booth') NOT NULL DEFAULT 'Rectangle',
    status ENUM('Active', 'Maintenance') NOT NULL DEFAULT 'Active',
    UNIQUE KEY uq_table_num (restaurant_id, table_number),
    FOREIGN KEY (restaurant_id) REFERENCES Restaurant(id)
        ON DELETE RESTRICT ON UPDATE CASCADE
);

-- 3. Strong Entity: Customer
CREATE TABLE IF NOT EXISTS Customer (
    id INT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    phone VARCHAR(30),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. 1:1 Dependent Entity (Shared PK/FK): CustomerProfile
CREATE TABLE IF NOT EXISTS CustomerProfile (
    customer_id INT PRIMARY KEY,
    seating_preference VARCHAR(50) DEFAULT 'Standard',
    dietary_preference VARCHAR(100) DEFAULT 'None',
    vip_tier ENUM('Regular', 'Silver', 'Gold') NOT NULL DEFAULT 'Regular',
    FOREIGN KEY (customer_id) REFERENCES Customer(id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- 5. Associative / Transactional Entity: Reservation
CREATE TABLE IF NOT EXISTS Reservation (
    id INT PRIMARY KEY AUTO_INCREMENT,
    customer_id INT NOT NULL,
    restaurant_id INT NOT NULL,
    start_time DATETIME NOT NULL,
    end_time DATETIME NOT NULL,
    party_size INT NOT NULL CHECK (party_size > 0),
    status ENUM('Pending', 'Confirmed', 'Seated', 'Completed', 'Cancelled', 'No-show') NOT NULL DEFAULT 'Pending',
    booking_source ENUM('Online', 'Telephone', 'Walk-in') NOT NULL DEFAULT 'Online',
    special_requests VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CHECK (end_time > start_time),
    FOREIGN KEY (customer_id) REFERENCES Customer(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    FOREIGN KEY (restaurant_id) REFERENCES Restaurant(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    INDEX ix_slot (restaurant_id, start_time, end_time, status),
    INDEX ix_customer (customer_id, start_time)
);

-- 6. 1:0..1 / 1:N Assignment Entity: TableAssignment
CREATE TABLE IF NOT EXISTS TableAssignment (
    reservation_id INT PRIMARY KEY,
    table_id INT NOT NULL,
    assigned_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (reservation_id) REFERENCES Reservation(id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (table_id) REFERENCES DiningTable(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    INDEX ix_table (table_id)
);

-- 7. Dependent Entity: Payment
CREATE TABLE IF NOT EXISTS Payment (
    id INT PRIMARY KEY AUTO_INCREMENT,
    reservation_id INT NOT NULL,
    amount DECIMAL(10,2) NOT NULL CHECK (amount >= 0),
    payment_method ENUM('UPI', 'Card', 'Cash', 'Demo Deposit') NOT NULL DEFAULT 'Demo Deposit',
    payment_status ENUM('Paid', 'RefundPending', 'Refunded') NOT NULL DEFAULT 'Paid',
    paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (reservation_id) REFERENCES Reservation(id)
        ON DELETE RESTRICT ON UPDATE CASCADE,
    INDEX ix_payment_res (reservation_id, payment_status)
);

-- 8. Genuine Weak Entity (Identification-Dependent): ReservationAudit
CREATE TABLE IF NOT EXISTS ReservationAudit (
    reservation_id INT NOT NULL,
    change_no INT NOT NULL,
    old_status VARCHAR(20),
    new_status VARCHAR(20) NOT NULL,
    changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (reservation_id, change_no),
    FOREIGN KEY (reservation_id) REFERENCES Reservation(id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- Triggers
DROP TRIGGER IF EXISTS CreateCustomerProfile;
DROP TRIGGER IF EXISTS ValidateTableAssignment;
DROP TRIGGER IF EXISTS ValidateReservationUpdate;
DROP TRIGGER IF EXISTS AuditReservationStatus;

DELIMITER $$

CREATE TRIGGER CreateCustomerProfile
AFTER INSERT ON Customer
FOR EACH ROW
BEGIN
    INSERT INTO CustomerProfile (customer_id) VALUES (NEW.id);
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

-- Stored Procedures
DROP PROCEDURE IF EXISTS CreateReservation$$
DROP PROCEDURE IF EXISTS AssignTable$$
DROP PROCEDURE IF EXISTS CancelReservation$$
DROP PROCEDURE IF EXISTS CompleteReservation$$

CREATE PROCEDURE CreateReservation(
    IN p_customer_id INT,
    IN p_restaurant_id INT,
    IN p_start DATETIME,
    IN p_end DATETIME,
    IN p_party_size INT,
    IN p_source VARCHAR(20),
    IN p_requests VARCHAR(255),
    OUT p_reservation_id INT
)
BEGIN
    IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start OR p_party_size <= 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Invalid booking interval or party size';
    END IF;

    INSERT INTO Reservation (
        customer_id, restaurant_id, start_time, end_time,
        party_size, booking_source, special_requests
    ) VALUES (
        p_customer_id, p_restaurant_id, p_start, p_end,
        p_party_size, COALESCE(NULLIF(p_source, ''), 'Online'), NULLIF(p_requests, '')
    );
    SET p_reservation_id = LAST_INSERT_ID();
END$$

CREATE PROCEDURE AssignTable(IN p_reservation_id INT, IN p_table_id INT)
BEGIN
    DECLARE v_locked_id INT DEFAULT NULL;
    DECLARE v_table_status VARCHAR(20);
    DECLARE v_res_status VARCHAR(20);
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;
    SELECT id, status INTO v_locked_id, v_table_status
    FROM DiningTable
    WHERE id = p_table_id
    FOR UPDATE;

    IF v_locked_id IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unknown dining table';
    END IF;
    IF v_table_status <> 'Active' THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Dining table is under maintenance';
    END IF;

    SELECT status INTO v_res_status
    FROM Reservation
    WHERE id = p_reservation_id
    FOR UPDATE;

    IF v_res_status IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unknown reservation';
    END IF;

    INSERT INTO TableAssignment (reservation_id, table_id)
    VALUES (p_reservation_id, p_table_id);

    UPDATE Reservation
    SET status = 'Confirmed'
    WHERE id = p_reservation_id;

    COMMIT;
END$$

CREATE PROCEDURE CancelReservation(IN p_reservation_id INT)
BEGIN
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;
    UPDATE Reservation
    SET status = 'Cancelled'
    WHERE id = p_reservation_id
      AND status IN ('Pending', 'Confirmed');

    IF ROW_COUNT() = 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Cannot cancel reservation in its current status';
    END IF;

    UPDATE Payment
    SET payment_status = 'RefundPending'
    WHERE reservation_id = p_reservation_id
      AND payment_status = 'Paid';

    COMMIT;
END$$

CREATE PROCEDURE CompleteReservation(IN p_reservation_id INT)
BEGIN
    UPDATE Reservation
    SET status = 'Completed'
    WHERE id = p_reservation_id
      AND status IN ('Confirmed', 'Seated');

    IF ROW_COUNT() = 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Only Confirmed or Seated reservations can be completed';
    END IF;
END$$

DELIMITER ;

-- Views
CREATE OR REPLACE VIEW BookingDetails AS
SELECT
    r.id,
    r.customer_id,
    c.name AS customer,
    c.email AS customer_email,
    r.restaurant_id,
    rt.name AS restaurant,
    rt.location,
    r.start_time,
    r.end_time,
    r.party_size,
    r.status,
    r.booking_source,
    r.special_requests,
    ta.table_id,
    dt.table_number
FROM Reservation r
JOIN Customer c ON c.id = r.customer_id
JOIN Restaurant rt ON rt.id = r.restaurant_id
LEFT JOIN TableAssignment ta ON ta.reservation_id = r.id
LEFT JOIN DiningTable dt ON dt.id = ta.table_id;

CREATE OR REPLACE VIEW RestaurantCounts AS
SELECT
    t.id,
    t.name,
    t.location,
    t.cuisine,
    COUNT(DISTINCT r.id) AS bookings,
    SUM(CASE WHEN r.status = 'Confirmed' THEN 1 ELSE 0 END) AS confirmed_bookings,
    COALESCE(SUM(CASE WHEN p.payment_status = 'Paid' THEN p.amount ELSE 0 END), 0) AS total_revenue
FROM Restaurant t
LEFT JOIN Reservation r ON r.restaurant_id = t.id
LEFT JOIN Payment p ON p.reservation_id = r.id
GROUP BY t.id, t.name, t.location, t.cuisine;

CREATE OR REPLACE VIEW ActiveAssignments AS
SELECT
    a.table_id,
    dt.table_number,
    dt.restaurant_id,
    r.id AS reservation_id,
    r.status,
    r.party_size,
    r.start_time,
    r.end_time
FROM TableAssignment a
JOIN Reservation r ON r.id = a.reservation_id
JOIN DiningTable dt ON dt.id = a.table_id
WHERE r.status IN ('Confirmed', 'Seated');
