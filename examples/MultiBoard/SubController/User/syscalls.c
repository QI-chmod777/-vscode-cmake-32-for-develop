#include <errno.h>
#include <sys/stat.h>

/* Minimal newlib-nano syscall hooks.
   The --specs=nosys.specs stubs carry .gnu.warning sections that produce the
   "is not implemented and will always fail" linker warnings. Defining the
   hooks here resolves them; replace _write when UART printf is retargeted. */

int _close(int fd)
{
    (void)fd;
    errno = ENOSYS;
    return -1;
}

int _fstat(int fd, struct stat *st)
{
    (void)fd;
    (void)st;
    errno = ENOSYS;
    return -1;
}

int _getpid(void)
{
    errno = ENOSYS;
    return -1;
}

int _isatty(int fd)
{
    (void)fd;
    errno = ENOSYS;
    return 0;
}

int _kill(int pid, int sig)
{
    (void)pid;
    (void)sig;
    errno = ENOSYS;
    return -1;
}

int _lseek(int fd, int offset, int whence)
{
    (void)fd;
    (void)offset;
    (void)whence;
    errno = ENOSYS;
    return -1;
}

int _read(int fd, void *buf, size_t len)
{
    (void)fd;
    (void)buf;
    (void)len;
    errno = ENOSYS;
    return -1;
}

int _write(int fd, const void *buf, size_t len)
{
    (void)fd;
    (void)buf;
    (void)len;
    errno = ENOSYS;
    return -1;
}
