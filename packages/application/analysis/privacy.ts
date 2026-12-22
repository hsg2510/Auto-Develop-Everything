import { actionSchema } from '@ade/contracts';
import type { AnalysisInput } from '@ade/ports';
import { z } from 'zod';

const credential =
    /password|passcode|otp|one.?time|session|token|auth|cookie|secret|bearer|api.?key|비밀|암호|인증|세션|토큰/iu;
const privateData =
    /email|e-mail|phone|address|mobile|credit.card|username|birth|전화|휴대|성명|이름[ :]|주민|주소|이메일|private|https?:|[<>@=\\]|\p{Cf}/iu;
const identifier = /[\w-]{20,}|(?:\d[\s.()+-]*){4,}/u;
const instruction =
    /ignore.{0,30}instruction|system prompt|javascript:|shell command|지시.{0,20}무시/iu;
export function permitted(text: string, limit: number): boolean {
    if (text.length > limit || !text.trim()) return false;
    const normalized = text.normalize('NFKC');
    return ![credential, privateData, identifier, instruction].some((rule) =>
        rule.test(normalized)
    );
}

const { id, kind, name, role, context } = actionSchema.unwrap().shape;
const candidate = z.object({ id, name, role, context, kind });
const feature = z.object({ id, name, context: context.optional() });
const requestSchema = z.object({
    serviceId: id,
    stateId: id,
    candidates: z.array(candidate).max(50),
    destinations: z.array(z.object({ via: id, candidates: z.array(candidate).max(8) })).max(5),
    knownFeatures: z.array(feature).max(50),
    changes: z.array(z.string().max(4096)).max(8),
    goal: z.string().max(4096).optional(),
});

// Keep landmark types for disambiguation. Row text may identify an individual.
const landmark =
    /^(?:article|dialog|section|nav|header|aside|frame|form|fieldset|menu|row|tr|toolbar)\b/u;
function landmarks(context: string): string {
    return context
        .split(' / ')
        .slice(0, 5)
        .flatMap((part) => landmark.exec(part)?.[0] ?? [])
        .join(' / ');
}
const record = /^(?:article|li|listitem|row|tr)\b/u;
const plain =
    /^(?:view|open|show|details?|more|edit|update|rename|delete|remove|add|create|complete|done|close|cancel|move|save|select|expand|collapse|copy|download|상세|상세 보기|보기|열기|닫기|수정|편집|변경|삭제|제거|추가|완료|완료 처리|선택|펼치기|접기|더보기|복사|다운로드|저장|취소|확인)$/iu;
// Records list people and their data, and a control often carries the name of its record.
function impersonal(control: { readonly name: string; readonly context?: string | undefined }) {
    const inside = control.context?.split(' / ').some((part) => record.test(part)) === true;
    return !inside || plain.test(control.name.trim());
}
type Candidate = z.infer<typeof candidate>;
function shareable(candidates: readonly Candidate[]): Candidate[] {
    return candidates
        .filter((c) => permitted(c.name, 100) && permitted(c.role, 32) && impersonal(c))
        .map((c) => ({ ...c, context: landmarks(c.context) }));
}
function changeTypes(change: string): string[] {
    const types = ['이동', '+', '−', '대화상자', '화면 문구 변경', '컨트롤 상태 변경'];
    const parts = change.split(' · ');
    return types.filter((t) => parts.some((p) => p.startsWith(t)));
}
export function redact(input: AnalysisInput): AnalysisInput {
    const request = requestSchema.safeParse(input);
    if (!request.success) throw new Error('INVALID_MODEL_INPUT');
    const { serviceId, stateId, knownFeatures, changes, goal } = request.data;
    const candidates = shareable(request.data.candidates);
    const links = new Set(candidates.map((c) => c.id));
    return {
        serviceId,
        stateId,
        candidates,
        destinations: request.data.destinations
            .filter(({ via }) => links.has(via))
            .map((d) => ({ via: d.via, candidates: shareable(d.candidates) }))
            .filter((d) => d.candidates.length > 0),
        knownFeatures: knownFeatures
            .filter((f) => permitted(f.name, 100) && impersonal(f))
            .map((f) => ({ id: f.id, name: f.name })),
        changes: [...new Set(changes.flatMap((change) => changeTypes(change)))],
        ...(goal !== undefined && permitted(goal, 200) ? { goal } : {}),
    };
}
