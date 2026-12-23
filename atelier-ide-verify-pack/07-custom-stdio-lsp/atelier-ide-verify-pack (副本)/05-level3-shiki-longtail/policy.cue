// Level 3 Shiki Long-Tail: CUE
package verify

#Server: {
    host: string | *"127.0.0.1"
    port: int & >1024 & <65535
}

local: #Server & {
    port: 3000
}
