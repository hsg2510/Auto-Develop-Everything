INSERT INTO members (id, code, name, role) VALUES
    (1, 'M-014', '한서윤', 'member'),
    (2, 'S-002', '오태경', 'staff'),
    (3, 'S-001', '문가람', 'owner');

INSERT INTO tools (id, name, kind, about, available) VALUES
    (1, '충전 드릴', 'power', '벽과 나무에 구멍을 뚫습니다. 날은 따로 드립니다.', 1),
    (2, '원형 톱', 'power', '두꺼운 판을 곧게 자릅니다.', 0),
    (3, '끌 세트', 'wood', '홈을 파고 다듬는 끌 여섯 자루입니다.', 1),
    (4, '레이저 거리계', 'measure', '방 크기를 한 번에 잽니다.', 1);

INSERT INTO tool_checks (tool_id, note, checked_on) VALUES
    (1, '충전지를 새것으로 바꿈', '2026-11-02'),
    (2, '덮개 나사를 조임', '2026-11-09');

INSERT INTO loans (id, tool_id, member_id, due, booked) VALUES
    (1, 3, 1, '12월 26일', 0),
    (2, 4, 1, '12월 29일', 0);

INSERT INTO bench_bookings (bench, slot, member_id) VALUES
    ('wood', 'morning', 2),
    ('metal', 'evening', 3);

INSERT INTO repairs (id, member_id, item, kind, symptom, status) VALUES
    (1, 1, '식탁 의자', 'chair', '다리가 흔들립니다', 'waiting'),
    (2, 1, '책상 조명', 'lamp', '불이 깜박입니다', 'working');

INSERT INTO wood_prices (wood, won_per_cm) VALUES
    ('pine', 60),
    ('oak', 140),
    ('birch', 110),
    ('walnut', 220);

INSERT INTO courses (id, title, level, about, seats) VALUES
    (1, '안전하게 톱 쓰기', 'first', '전동 톱을 처음 켜는 분께 맞습니다.', 4),
    (2, '작은 의자 만들기', 'next', '네 번에 걸쳐 의자 하나를 완성합니다.', 0);

INSERT INTO notice_settings (member_id, before_due, course_news, way) VALUES
    (1, 1, 0, 'app'),
    (2, 1, 0, 'app'),
    (3, 1, 1, 'app');

INSERT INTO stock_items (id, name, amount) VALUES
    (1, '사포 묶음', 24),
    (2, '나무 풀', 8);
