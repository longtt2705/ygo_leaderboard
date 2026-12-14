import type { BackgroundFocus } from '@/types';

export type ArtworkVariant = 'champion' | 'contender' | 'detail' | 'standings';
type Crop = Required<BackgroundFocus>;

const defaultY = { champion: 37, contender: 38, detail: 22, standings: 42 };

function percent(value: number) {
    return Math.round(Math.max(0, Math.min(value, 100)));
}

// Automatic focus aligns the chosen point above the nameplate or in the middle of the row.
function target(variant: ArtworkVariant) {
    return variant === 'standings' ? { x: 50, y: 50 } : { x: 60, y: 28 };
}

export function artworkStyle(variant: ArtworkVariant, focus?: BackgroundFocus) {
    if (!focus) return;
    if (focus.zoom !== undefined) {
        // The same anchor on the image and its box keeps both edges reachable at every zoom.
        const position = `${focus.x}% ${focus.y}%`;
        return { objectPosition: position, transformOrigin: position, transform: `scale(${focus.zoom / 100})` };
    }
    const aim = target(variant);
    const offset = (point: number, destination: number, unit: string) =>
        `clamp(100%, calc(${point}% + ${destination - point}${unit}), 0%)`;
    return { objectPosition: `${offset(focus.x, aim.x, 'cqw')} ${offset(focus.y, aim.y, 'cqh')}` };
}

// Convert the current cover crop to a manual pan without jumping when dragging starts.
export function measureCrop(variant: ArtworkVariant, focus: BackgroundFocus | undefined,
    width: number, height: number, ratio: number) {
    const zoom = focus?.zoom ?? 100;
    const overflowX = Math.max(width, height * ratio) * zoom / 100 - width;
    const overflowY = Math.max(height, width / ratio) * zoom / 100 - height;
    const aim = target(variant);
    const anchor = (point: number, destination: number, size: number, overflow: number) =>
        focus?.zoom !== undefined || overflow < 0.01 ? point : percent(point + (point - destination) * size / overflow);
    const crop: Crop = {
        x: focus ? anchor(focus.x, aim.x, width, overflowX) : 50,
        y: focus ? anchor(focus.y, aim.y, height, overflowY) : defaultY[variant],
        zoom,
    };
    return { crop, overflowX, overflowY };
}

export function panCrop({ crop, overflowX, overflowY }: ReturnType<typeof measureCrop>, dx: number, dy: number): Crop {
    return {
        x: overflowX < 0.01 ? crop.x : percent(crop.x - dx * 100 / overflowX),
        y: overflowY < 0.01 ? crop.y : percent(crop.y - dy * 100 / overflowY),
        zoom: crop.zoom,
    };
}
