import {
    Children,
    createContext,
    isValidElement,
    useContext,
    useEffect,
    useMemo,
    useState,
    type AnchorHTMLAttributes,
    type MouseEvent,
    type ReactNode,
} from 'react';

// react-router에서 쓰던 것만 남긴 작은 구현. 이름과 쓰는 법은 그대로다.

export interface NavigateOptions {
    readonly replace?: boolean;
}
type Go = (to: string, options?: NavigateOptions) => void;
interface History {
    readonly path: string;
    readonly go: Go;
}
const HistoryContext = createContext<History>({
    path: '/',
    go: () => {
        throw new Error('BrowserRouter 밖에서는 이동할 수 없다');
    },
});
const ParamsContext = createContext<Readonly<Record<string, string>>>({});
const OutletContext = createContext<readonly ReactNode[]>([]);

export function BrowserRouter({ children }: { readonly children: ReactNode }): ReactNode {
    const [path, setPath] = useState(() => globalThis.location.pathname);
    useEffect(() => {
        const sync = () => {
            setPath(globalThis.location.pathname);
        };
        globalThis.addEventListener('popstate', sync);
        return () => {
            globalThis.removeEventListener('popstate', sync);
        };
    }, []);
    const history = useMemo<History>(
        () => ({
            path,
            go: (to, { replace = false } = {}) => {
                if (replace) globalThis.history.replaceState(null, '', to);
                else globalThis.history.pushState(null, '', to);
                setPath(to);
            },
        }),
        [path]
    );
    return <HistoryContext.Provider value={history}>{children}</HistoryContext.Provider>;
}

export interface RouteProps {
    readonly path?: string;
    readonly index?: boolean;
    readonly element?: ReactNode;
    readonly children?: ReactNode;
}
export function Route(_props: RouteProps): ReactNode {
    throw new Error('Route는 Routes 안에서만 쓴다');
}

interface Branch {
    readonly pattern: readonly string[];
    readonly elements: readonly ReactNode[];
}
function segments(path: string): readonly string[] {
    return path.split('/').filter((part) => part !== '');
}
function branches(
    routes: ReactNode,
    base: readonly string[],
    parents: readonly ReactNode[]
): readonly Branch[] {
    return Children.toArray(routes).flatMap((route) => {
        if (!isValidElement<RouteProps>(route)) return [];
        const { path = '', element, children } = route.props;
        const pattern = [...base, ...segments(path)];
        const elements = element === undefined ? parents : [...parents, element];
        return children === undefined
            ? [{ pattern, elements }]
            : branches(children, pattern, elements);
    });
}
/** 적힌 순서와 상관없이 `*`는 맞는 주소가 하나도 없을 때만 쓴다. */
function isRest({ pattern }: Branch): boolean {
    return pattern.at(-1) === '*';
}
function match(pattern: readonly string[], path: string): Record<string, string> | undefined {
    const parts = segments(path);
    if (pattern.at(-1) === '*') return {};
    if (parts.length !== pattern.length) return undefined;
    const params: Record<string, string> = {};
    for (const [index, name] of pattern.entries()) {
        const part = parts[index] ?? '';
        if (name.startsWith(':')) params[name.slice(1)] = decodeURIComponent(part);
        else if (name !== part) return undefined;
    }
    return params;
}
function Chain({ elements }: { readonly elements: readonly ReactNode[] }): ReactNode {
    const [first, ...rest] = elements;
    return <OutletContext.Provider value={rest}>{first}</OutletContext.Provider>;
}
export function Routes({ children }: { readonly children: ReactNode }): ReactNode {
    const { path } = useContext(HistoryContext);
    const all = branches(children, [], []);
    const ranked = [...all.filter((item) => !isRest(item)), ...all.filter((item) => isRest(item))];
    for (const { pattern, elements } of ranked) {
        const params = match(pattern, path);
        if (params)
            return (
                <ParamsContext.Provider value={params}>
                    <Chain elements={elements} />
                </ParamsContext.Provider>
            );
    }
    return null;
}
export function Outlet(): ReactNode {
    const rest = useContext(OutletContext);
    return rest.length === 0 ? null : <Chain elements={rest} />;
}

export function useParams(): Readonly<Partial<Record<string, string>>> {
    return useContext(ParamsContext);
}
export function useNavigate(): Go {
    return useContext(HistoryContext).go;
}
export function Navigate({ to, replace = false }: { to: string; replace?: boolean }): ReactNode {
    const go = useNavigate();
    useEffect(() => {
        go(to, { replace });
    }, [go, to, replace]);
    return null;
}

export interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
    readonly to: string;
}
export function Link({ to, children, ...rest }: LinkProps): ReactNode {
    const go = useNavigate();
    const follow = (event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        go(to);
    };
    return (
        <a {...rest} href={to} onClick={follow}>
            {children}
        </a>
    );
}
export function NavLink(props: LinkProps): ReactNode {
    const { path } = useContext(HistoryContext);
    return <Link {...props} aria-current={path === props.to ? 'page' : undefined} />;
}
