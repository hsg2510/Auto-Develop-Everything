import { useState, type ReactNode } from 'react';
import { fetchCourses, findRoom, takeSeat, type Course } from '../../api/workshop.js';
import { useAction } from '../../hooks/use-action.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { Button } from '../../ui/button.js';
import { CheckField } from '../../ui/field.js';

function CourseCard({ course }: { readonly course: Course }): ReactNode {
    const [open, setOpen] = useState(false);
    const seat = useAction(() => takeSeat(course.id));
    const full = course.seats === 0;
    return (
        <li>
            <h2>{course.title}</h2>
            <p>{full ? '자리가 다 찼습니다' : `남은 자리 ${String(course.seats)}`}</p>
            <button
                type="button"
                aria-expanded={open}
                onClick={() => {
                    setOpen(!open);
                }}
            >
                자세히 보기
            </button>
            {!full && (
                <Button tone="main" onClick={seat.run} disabled={seat.busy}>
                    신청하기
                </Button>
            )}
            {open && <p>{course.about}</p>}
            <p className="notice">{seat.message}</p>
        </li>
    );
}

export function CoursesPage(): ReactNode {
    const courses = useLoaded(fetchCourses, 'courses') ?? [];
    const [onlyFirst, setOnlyFirst] = useState(false);
    const room = useAction(findRoom);
    const visible = onlyFirst ? courses.filter(({ level }) => level === 'first') : courses;

    return (
        <>
            <h1>강습</h1>
            <CheckField label="처음 배우는 분만" checked={onlyFirst} onChange={setOnlyFirst} />
            <Button onClick={room.run}>강의실 위치 보기</Button>
            <p className="notice">{room.message}</p>
            <ul className="cards">
                {visible.map((course) => (
                    <CourseCard key={course.id} course={course} />
                ))}
            </ul>
        </>
    );
}
