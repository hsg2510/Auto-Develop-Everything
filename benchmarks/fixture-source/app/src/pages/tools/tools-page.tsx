import { useState, type ReactNode } from 'react';
import { fetchTools, type Tool } from '../../api/tools.js';
import { useLoaded } from '../../hooks/use-loaded.js';
import { Link } from '../../router/index.js';
import { LIMITS } from '../../shared/limits.js';
import { TOOL_KINDS } from '../../shared/options.js';
import { Button } from '../../ui/button.js';
import { CheckField, SelectField, TextField } from '../../ui/field.js';

interface Filter {
    readonly name: string;
    readonly kind: string;
    readonly onlyFree: boolean;
}
const everything: Filter = { name: '', kind: '', onlyFree: false };

function fits(tool: Tool, { name, kind, onlyFree }: Filter): boolean {
    if (onlyFree && !tool.available) return false;
    return tool.name.includes(name.trim()) && (kind === '' || tool.kind === kind);
}

function ToolCard({ tool }: { readonly tool: Tool }): ReactNode {
    return (
        <li>
            <h2>{tool.name}</h2>
            <p>{tool.available ? '지금 빌릴 수 있습니다' : '누가 쓰고 있습니다'}</p>
            <Link to={`/tools/${String(tool.id)}`}>자세히 보기</Link>
        </li>
    );
}

export function ToolsPage(): ReactNode {
    const [filter, setFilter] = useState(everything);
    const tools = useLoaded(fetchTools, 'tools') ?? [];
    const change = (part: Partial<Filter>) => {
        setFilter({ ...filter, ...part });
    };
    return (
        <>
            <h1>공구 빌리기</h1>
            <div className="row">
                <TextField
                    label="공구 이름"
                    value={filter.name}
                    maxLength={LIMITS.toolName}
                    onChange={(name) => {
                        change({ name });
                    }}
                />
                <SelectField
                    label="분류"
                    value={filter.kind}
                    options={TOOL_KINDS}
                    placeholder="모든 분류"
                    onChange={(kind) => {
                        change({ kind });
                    }}
                />
                <CheckField
                    label="빌릴 수 있는 것만"
                    checked={filter.onlyFree}
                    onChange={(onlyFree) => {
                        change({ onlyFree });
                    }}
                />
                <Button
                    onClick={() => {
                        setFilter(everything);
                    }}
                >
                    조건 지우기
                </Button>
            </div>
            <ul className="cards">
                {tools
                    .filter((tool) => fits(tool, filter))
                    .map((tool) => (
                        <ToolCard key={tool.id} tool={tool} />
                    ))}
            </ul>
        </>
    );
}
