/** 浏览器预览入口（npm run dev），使用假广告和 localStorage */
import { setFestivalOverride, type FestivalId } from '../core';
import { boot } from '../main';
import { createWebDisplay, createWebPlatform } from '../platform/web';

const canvas = document.getElementById('game') as HTMLCanvasElement;

// ?festival=christmas：不管今天几号都打开这个节日（预览、自测用；微信版没有这个开关，活动日期写死在包里）
setFestivalOverride(new URLSearchParams(window.location.search).get('festival') as FestivalId | null);
const platform = createWebPlatform();

// 方便在浏览器控制台里调试：game.state、platform.ads.outcome = 'closed'
Object.assign(window, { platform });
boot(platform, createWebDisplay(canvas), (game) => Object.assign(window, { game }));
