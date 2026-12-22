// The lamps of the light page: where they hang, and the shader that draws them.
import { itemAt, type Item, type Point } from './studio-canvas.js';

export interface Lamp extends Item {
    readonly name: string;
}
export const lightSize = { width: 640, height: 360 } as const;
/** In the order of the shader uniform `lit`. */
export const lamps: readonly Lamp[] = [
    {
        id: 'red',
        name: '붉은 등',
        shape: { form: 'circle', at: { x: 110, y: 120 }, radius: 44 },
        color: '#e0564a',
    },
    {
        id: 'yellow',
        name: '노란 등',
        shape: { form: 'rect', at: { x: 215, y: 80 }, width: 100, height: 80 },
        color: '#f6d264',
    },
    {
        id: 'blue',
        name: '푸른 등',
        shape: { form: 'circle', at: { x: 430, y: 120 }, radius: 56 },
        color: '#5aa9e6',
    },
    {
        id: 'white',
        name: '흰 등',
        shape: { form: 'rect', at: { x: 540, y: 60 }, width: 30, height: 120 },
        color: '#f1efe6',
    },
];
export function lampAt(point: Point): Lamp | undefined {
    return itemAt(lamps, point);
}
/** Centre of the drifting speck of light. It is part of the picture and not a control. */
export function speckAt(ms: number): Point {
    return { x: 320 + 240 * Math.sin(ms / 1300), y: 312 };
}

export const vertexShader = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0.0, 1.0); }`;
/** Works in canvas pixels with the origin at the upper left, like the hit test above. */
export const fragmentShader = `
precision mediump float;
uniform vec4 lit;
uniform vec2 speck;

float disc(vec2 p, vec2 centre, float radius) {
    return 1.0 - smoothstep(radius - 1.0, radius, distance(p, centre));
}
float panel(vec2 p, vec2 corner, vec2 size) {
    vec2 inner = step(corner, p) * step(p, corner + size);
    return inner.x * inner.y;
}
void main() {
    vec2 p = vec2(gl_FragCoord.x, ${lightSize.height.toFixed(1)} - gl_FragCoord.y);
    vec4 power = 0.22 + 0.78 * lit;
    vec3 wall = vec3(0.110, 0.145, 0.188);
    vec3 color = mix(wall, vec3(0.878, 0.337, 0.290) * power.x, disc(p, vec2(110.0, 120.0), 44.0));
    vec3 warm = mix(vec3(0.965, 0.824, 0.392), vec3(0.851, 0.604, 0.169), (p.y - 80.0) / 80.0);
    color = mix(color, warm * power.y, panel(p, vec2(215.0, 80.0), vec2(100.0, 80.0)));
    float glow = 1.0 - smoothstep(16.0, 56.0, distance(p, vec2(430.0, 120.0)));
    color = mix(color, vec3(0.353, 0.663, 0.902) * power.z, glow);
    color = mix(color, vec3(0.945, 0.937, 0.902) * power.w, panel(p, vec2(540.0, 60.0), vec2(30.0, 120.0)));
    color = mix(color, vec3(0.980, 0.949, 0.780), disc(p, speck, 12.0));
    gl_FragColor = vec4(color, 1.0);
}`;
