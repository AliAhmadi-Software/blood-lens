// ABI shims for synchronous Win32 reads. Blood owns the bytes and the policy.
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

// 0xffffffff = retry with the ordinary runtime. A full buffer is inconclusive.
static inline uint32_t read_source(const uint8_t *path, size_t n, uint8_t *dst,
                                   size_t cap, uint64_t *open_ns,
                                   uint64_t *read_ns, uint64_t *close_ns) {
    LARGE_INTEGER a, b, c, d, hz;
    wchar_t wide[1024];
    if (!n || n>=1024 || !cap || cap>UINT32_MAX || memchr(path,0,n)) return UINT32_MAX;
    int len=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,(const char*)path,(int)n,wide,1023);
    if(!len) return UINT32_MAX;
    wide[len]=0;
    if (open_ns) QueryPerformanceCounter(&a);
    HANDLE h=CreateFileW(wide,FILE_READ_DATA,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,
                          NULL,OPEN_EXISTING,FILE_FLAG_SEQUENTIAL_SCAN,NULL);
    if(h==INVALID_HANDLE_VALUE) return UINT32_MAX;
    if (open_ns) QueryPerformanceCounter(&b);
    DWORD count=0;
    BOOL ok=ReadFile(h,dst,(DWORD)cap,&count,NULL);
    if (open_ns) QueryPerformanceCounter(&c);
    CloseHandle(h);
    if (open_ns) {
        QueryPerformanceCounter(&d);
        QueryPerformanceFrequency(&hz);
        *open_ns  = (b.QuadPart-a.QuadPart)*1000000000ULL/hz.QuadPart;
        *read_ns  = (c.QuadPart-b.QuadPart)*1000000000ULL/hz.QuadPart;
        *close_ns = (d.QuadPart-c.QuadPart)*1000000000ULL/hz.QuadPart;
    }
    return ok ? count : UINT32_MAX;
}

uint32_t ffi_read(const uint8_t *path, size_t n, uint8_t *dst, size_t cap) {
    return read_source(path,n,dst,cap,NULL,NULL,NULL);
}

uint32_t ffi_timed_read(const uint8_t *path, size_t n, uint8_t *dst, size_t cap,
                        uint64_t *open_ns, uint64_t *read_ns, uint64_t *close_ns) {
    return read_source(path,n,dst,cap,open_ns,read_ns,close_ns);
}

// FindFirstFileExW returns the logical size with each name. No second stat.
typedef struct { HANDLE h; WIN32_FIND_DATAW entry; BOOL first; } Listing;
uint64_t ffi_find(const uint8_t *path, size_t n) {
    wchar_t wide[1024];
    if(!n || n>=1022 || memchr(path,0,n)) return 0;
    int len=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,(const char*)path,(int)n,wide,1022);
    if(!len) return 0;
    wide[len++]=L'*';wide[len]=0;
    Listing *ls=malloc(sizeof *ls);
    if(!ls) return 0;
    ls->first=TRUE;
    ls->h=FindFirstFileExW(wide,FindExInfoBasic,&ls->entry,FindExSearchNameMatch,NULL,0);
    if(ls->h==INVALID_HANDLE_VALUE){free(ls);return 0;}
    return (uintptr_t)ls;
}
void ffi_find_end(uint64_t handle) {
    Listing *ls=(Listing*)(uintptr_t)handle;
    FindClose(ls->h);
    free(ls);
}
uint32_t ffi_find_next(uint64_t handle, uint8_t *out, size_t cap, uint64_t *size, uint32_t *attr) {
    Listing *ls=(Listing*)(uintptr_t)handle;
    if(!ls->first && !FindNextFileW(ls->h,&ls->entry))
        return GetLastError()==ERROR_NO_MORE_FILES ? 0 : UINT32_MAX;
    ls->first=FALSE;
    *attr=ls->entry.dwFileAttributes;
    *size=((uint64_t)ls->entry.nFileSizeHigh<<32)|ls->entry.nFileSizeLow;
    int n=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,ls->entry.cFileName,-1,(char*)out,(int)cap,NULL,NULL);
    return n>1 ? (uint32_t)n-1 : UINT32_MAX;
}

// One contiguous report. On any failure let the runtime retry and propagate I/O errors.
uint32_t ffi_write_report(const uint8_t *path, size_t n, const uint8_t *data, size_t size) {
    wchar_t wide[1024];
    if(!n || n>=1024 || size>UINT32_MAX || memchr(path,0,n)) return 0;
    int len=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,(const char*)path,(int)n,wide,1023);
    if(!len) return 0;
    wide[len]=0;
    HANDLE h=CreateFileW(wide,GENERIC_WRITE,FILE_SHARE_READ,NULL,CREATE_ALWAYS,FILE_ATTRIBUTE_NORMAL,NULL);
    if(h==INVALID_HANDLE_VALUE) return 0;
    DWORD wrote=0;
    BOOL ok=WriteFile(h,data,(DWORD)size,&wrote,NULL);
    return CloseHandle(h) && ok && wrote==size;
}
