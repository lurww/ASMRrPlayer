// hls.js 的 light 构建（体积更小）没有随包提供独立类型入口，
// 运行时是同一套 API，类型直接复用主入口的声明。
declare module 'hls.js/light' {
  import Hls from 'hls.js';
  export default Hls;
}
