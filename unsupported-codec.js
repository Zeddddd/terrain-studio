// These optional codecs are excluded from the offline build and input allowlist.
export class ZSTDDecoder {
 init(){throw Error('不支持 ZSTD 压缩')}
}
export default {decode(){throw Error('不支持 LERC 压缩')}}
