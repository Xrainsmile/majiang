/** 由 vite.config.ts 在构建时注入，菜单角落显示给家人核对版本 */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_FAMILY_KEY?: string;
  readonly VITE_SYNC_BASE?: string;
}
