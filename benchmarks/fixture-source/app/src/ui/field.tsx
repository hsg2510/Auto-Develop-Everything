import type { ReactNode } from 'react';
import type { Option } from '../shared/options.js';

/** 이름표가 붙은 입력 칸. 안에 input이나 select를 하나 넣는다. */
export function Field(props: { readonly label: string; readonly children: ReactNode }): ReactNode {
    return (
        <label className="field">
            <span>{props.label}</span>
            {props.children}
        </label>
    );
}

interface TextFieldProps {
    readonly label: string;
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly maxLength?: number;
    readonly required?: boolean;
}
export function TextField({ label, value, onChange, ...limits }: TextFieldProps): ReactNode {
    return (
        <Field label={label}>
            <input
                type="text"
                value={value}
                onChange={(event) => {
                    onChange(event.target.value);
                }}
                {...limits}
            />
        </Field>
    );
}

interface SelectFieldProps {
    readonly label: string;
    readonly value: string;
    readonly options: readonly Option[];
    readonly onChange: (value: string) => void;
    readonly placeholder?: string;
}
export function SelectField({
    label,
    value,
    options,
    onChange,
    placeholder = '선택하세요',
}: SelectFieldProps): ReactNode {
    return (
        <Field label={label}>
            <select
                value={value}
                onChange={(event) => {
                    onChange(event.target.value);
                }}
            >
                <option value="">{placeholder}</option>
                {options.map((option) => (
                    <option key={option.value} value={option.value}>
                        {option.label}
                    </option>
                ))}
            </select>
        </Field>
    );
}

interface CheckFieldProps {
    readonly label: string;
    readonly checked: boolean;
    readonly onChange: (checked: boolean) => void;
}
export function CheckField({ label, checked, onChange }: CheckFieldProps): ReactNode {
    return (
        <label className="check">
            <input
                type="checkbox"
                checked={checked}
                onChange={(event) => {
                    onChange(event.target.checked);
                }}
            />{' '}
            {label}
        </label>
    );
}
