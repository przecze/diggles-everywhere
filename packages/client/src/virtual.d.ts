/** The game worker's address (vite.config.ts serverWorker()). */
declare module "virtual:app-server-worker" {
  const url: string;
  export default url;
}
