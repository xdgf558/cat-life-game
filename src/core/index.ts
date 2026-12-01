/**
 * 规则层入口。core/ 里不出现 wx.、DOM 和引擎调用，所有时间和随机数由调用方传入，
 * 保证可以在命令行里跑单元测试。界面应通过 Game 指令层调用，不直接调用各规则模块。
 */
export * from './adoption';
export * from './ads';
export * from './album';
export * from './board';
export * from './config';
export * from './captions';
export * from './content';
export * from './day';
export * from './energy';
export * from './festival';
export * from './game';
export * from './home';
export * from './items';
export * from './layout';
export * from './ledger';
export * from './milestones';
export * from './outing';
export * from './orders';
export * from './progression';
export * from './rng';
export * from './save';
export * from './state';
export * from './stories';
export * from './seasons';
export * from './report';
export * from './themes';
export * from './tutorial';
export * from './util';
export * from './wish';
