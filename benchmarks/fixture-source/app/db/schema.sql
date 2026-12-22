-- 모퉁이 공방 자료 구조. 바꿀 때는 seed.sql도 함께 본다.
PRAGMA foreign_keys = ON;

CREATE TABLE members (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'staff', 'owner'))
);

CREATE TABLE tools (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    about TEXT,
    available INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE tool_checks (
    id INTEGER PRIMARY KEY,
    tool_id INTEGER NOT NULL REFERENCES tools (id) ON DELETE CASCADE,
    note TEXT NOT NULL,
    checked_on TEXT NOT NULL
);

CREATE TABLE loans (
    id INTEGER PRIMARY KEY,
    tool_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    due TEXT NOT NULL,
    booked INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (tool_id) REFERENCES tools (id),
    FOREIGN KEY (member_id) REFERENCES members (id)
);

CREATE TABLE tool_waits (
    tool_id INTEGER NOT NULL REFERENCES tools (id),
    member_id INTEGER NOT NULL REFERENCES members (id),
    since TEXT NOT NULL,
    PRIMARY KEY (tool_id, member_id)
);

CREATE TABLE bench_bookings (
    id INTEGER PRIMARY KEY,
    bench TEXT NOT NULL,
    slot TEXT NOT NULL,
    member_id INTEGER REFERENCES members (id),
    UNIQUE (bench, slot, member_id)
);

CREATE TABLE helper_calls (
    id INTEGER PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES members (id),
    slot TEXT NOT NULL,
    note TEXT
);

CREATE TABLE repairs (
    id INTEGER PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES members (id),
    item TEXT NOT NULL,
    kind TEXT NOT NULL,
    symptom TEXT,
    status TEXT NOT NULL DEFAULT 'waiting'
);

CREATE TABLE wood_prices (
    wood TEXT NOT NULL UNIQUE,
    won_per_cm INTEGER NOT NULL
);

CREATE TABLE courses (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    level TEXT NOT NULL,
    about TEXT,
    seats INTEGER NOT NULL
);

CREATE TABLE course_seats (
    id INTEGER PRIMARY KEY,
    course_id INTEGER NOT NULL REFERENCES courses (id),
    member_id INTEGER NOT NULL REFERENCES members (id)
);

CREATE TABLE notice_settings (
    member_id INTEGER NOT NULL UNIQUE REFERENCES members (id),
    before_due INTEGER NOT NULL DEFAULT 1,
    course_news INTEGER NOT NULL DEFAULT 0,
    way TEXT NOT NULL
);

CREATE TABLE stock_items (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    amount INTEGER NOT NULL
);

CREATE TABLE laser_jobs (
    id INTEGER PRIMARY KEY,
    member_id INTEGER NOT NULL REFERENCES members (id),
    title TEXT NOT NULL
);
