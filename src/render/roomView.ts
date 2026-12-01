import type { FurnitureId, PlacedFurniture, RoomId, RoomSkinId } from '../core';
import type { IDisplay, ImageLike } from '../platform/types';
import { FURNITURE_SPOTS } from './furniture';
import type { Images } from './images';
import { hudRow } from './layout';
import { SKIN_DECO_SPOTS, SKIN_STYLE } from './roomSkins';
import type { Rect } from './ui/draw';

const LAYERS = { flat: 0, wall: 1, floor: 2 };

/**
 * 家里家具可见、可点到的屏幕区域。
 * 顶边避开顶部状态栏和布置模式的「完成」按钮（高 36 + 4pt 触控外扩），
 * 这样短屏上把墙面家具拖到右上角时，点中心或按住拖动都不会误点「完成」退出布置。
 */
export function roomViewRect(display: IDisplay): Rect {
  const top = hudRow(display).y + 42;
  return { x: 0, y: top, w: display.width, h: Math.max(0, display.height - top) };
}

/** 一件摆着的家具在屏幕（或名片）上占的区域。缩放只用于布置时拿起来的那一下 */
export function furnitureRect(frame: Rect, p: Pick<PlacedFurniture, 'id' | 'x' | 'bottom'>, img: ImageLike, scale = 1): Rect {
  const w = frame.w * FURNITURE_SPOTS[p.id].w * scale;
  const h = w * img.height / img.width;
  const bottom = frame.y + frame.h * p.bottom;
  return { x: frame.x + frame.w * p.x - w / 2, y: bottom - h, w, h };
}

/**
 * 把家具挪进看得到的区域：平板这类大屏上房间背景会放大、顶部被裁掉一截，
 * 房间范围内的位置（例如墙面最上沿）可能整件落在屏幕外，点不到也拖不回来。
 * 上下方向整件留在 view 里（顶部有按钮条，只露半截不好点）；左右方向至少露出一半，
 * 手机上贴着左右边摆的手感不变。比 view 还大时居中。本来就符合的原样返回。
 */
export function keepInView(
  frame: Rect, p: Pick<PlacedFurniture, 'id' | 'x' | 'bottom'>, img: ImageLike, view: Rect,
): { x: number; bottom: number } {
  const r = furnitureRect(frame, p, img);
  /** overhang：允许伸出 view 的长度 */
  const shift = (start: number, size: number, lo: number, len: number, overhang: number) => {
    if (size - 2 * overhang >= len) return lo + len / 2 - (start + size / 2);
    if (start < lo - overhang) return lo - overhang - start;
    if (start + size > lo + len + overhang) return lo + len + overhang - (start + size);
    return 0;
  };
  const dx = shift(r.x, r.w, view.x, view.w, r.w / 2);
  const dy = shift(r.y, r.h, view.y, view.h, 0);
  if (!dx && !dy) return { x: p.x, bottom: p.bottom };
  return { x: p.x + dx / frame.w, bottom: p.bottom + dy / frame.h };
}

export interface RoomDrawOptions {
  /** 布置时手指拿着的家具：稍微放大一点、带投影，照常排前后 */
  lifted?: FurnitureId;
  /** 屏幕上看得到的区域：存档里的位置在这台设备上看不到时，挪进来画（点选也按画出来的位置） */
  view?: Rect;
  /** 另外站在地上的东西（雪球）：各按自己的脚底和家具、小橘排前后；脚底一样高时小橘在前 */
  others?: readonly { feetY: number; draw: () => void }[];
  /** 墙地换色：背景上叠一层淡色，墙上挂一件小装饰（在墙面家具后面） */
  skin?: RoomSkinId;
}

/**
 * 按存档里的摆放画这个房间的家具（翻转的左右镜像），和小橘一起排前后：
 * 地毯、墙面在底层，地面家具和猫按脚下位置排。屏幕和名片共用同一套坐标。
 * 按画的先后顺序返回每件家具的区域，布置时用来判断点到了哪件（后画的在上面）。
 */
export function drawRoomContents(
  ctx: CanvasRenderingContext2D, images: Images, room: RoomId, layout: readonly PlacedFurniture[],
  frame: Rect, feetY: number, drawCat: () => void, options: RoomDrawOptions = {},
): { id: FurnitureId; rect: Rect }[] {
  const objects: { layer: number; bottom: number; id?: FurnitureId; rect?: Rect; draw: () => void }[] = [];
  const style = options.skin ? SKIN_STYLE[options.skin] : null;
  if (style?.tint) {
    ctx.fillStyle = style.tint;
    ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
  }
  const deco = style?.deco ? images.get(style.deco) : undefined;
  if (deco) {
    const spot = SKIN_DECO_SPOTS[room];
    const w = frame.w * spot.w;
    const h = w * deco.height / deco.width;
    const bottom = frame.y + frame.h * spot.bottom;
    // 排在墙面这一层最前面（-1）：墙面家具摆到这里时盖住它，不会被它挡住
    objects.push({ layer: LAYERS.wall, bottom: -Infinity, draw: () => ctx.drawImage(deco, frame.x + frame.w * spot.x - w / 2, bottom - h, w, h) });
  }
  for (const p of layout) {
    const img = images.get(`furn_${p.id}`);
    if (p.room !== room || !img || !FURNITURE_SPOTS[p.id]) continue;
    const lifted = options.lifted === p.id;
    const at = options.view ? { ...p, ...keepInView(frame, p, img, options.view) } : p;
    const r = furnitureRect(frame, at, img, lifted ? 1.06 : 1);
    const layer = LAYERS[FURNITURE_SPOTS[p.id].layer];
    // 墙面和贴地家具只和同层排前后：挪进屏幕时按存档里的原位置排，保留原有的前后顺序，
    // 不会因为更高的家具被推到同一顶边后反过来盖住矮一点的家具
    const sortBottom = layer < LAYERS.floor ? p.bottom : at.bottom;
    objects.push({
      layer, bottom: frame.y + frame.h * sortBottom, id: p.id, rect: r,
      draw: () => {
        if (lifted) {
          ctx.beginPath();
          ctx.ellipse?.(r.x + r.w / 2, r.y + r.h + 4, r.w * 0.42, r.w * 0.08, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(80, 50, 30, 0.22)';
          ctx.fill();
        }
        if (!p.flip) return ctx.drawImage(img, r.x, r.y, r.w, r.h);
        ctx.save();
        ctx.translate(r.x + r.w / 2, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(img, -r.w / 2, r.y, r.w, r.h);
        ctx.restore();
      },
    });
  }
  for (const o of options.others ?? []) objects.push({ layer: 2, bottom: o.feetY, draw: o.draw });
  objects.push({ layer: 2, bottom: feetY, draw: drawCat });
  objects.sort((a, b) => a.layer - b.layer || a.bottom - b.bottom);
  for (const object of objects) object.draw();
  return objects.filter((o) => o.id && o.rect).map((o) => ({ id: o.id!, rect: o.rect! }));
}
