package measure

/*
#include <libproc.h>
#include <mach/mach_time.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <errno.h>

static int read_v6(int pid, struct rusage_info_v6 *ri) {
	return proc_pid_rusage(pid, RUSAGE_INFO_V6, (rusage_info_t *)ri);
}

// Block until pid has exited but leave it a zombie, so its counters can still be read.
static int wait_nowait(int pid) {
	siginfo_t info;
	int rc;
	do {
		rc = waitid(P_PID, (id_t)pid, &info, WEXITED | WNOWAIT);
	} while (rc == -1 && errno == EINTR);
	return rc;
}

static void timebase(uint32_t *numer, uint32_t *denom) {
	mach_timebase_info_data_t tb;
	mach_timebase_info(&tb);
	*numer = tb.numer;
	*denom = tb.denom;
}
*/
import "C"

import (
	"fmt"
	"sync"
)

// rusageV6 holds the fields of rusage_info_v6 that runstat uses, with times already in ns.
type rusageV6 struct {
	UserNs, SysNs, PUserNs, PSysNs   uint64
	Instructions, Cycles             uint64
	PInstructions, PCycles           uint64
	EnergyNJ, PEnergyNJ              uint64
	PhysFootprintB, PeakFootprintB   uint64
	Pageins, DiskReadB, DiskWriteB   uint64
	RunnableNs                       uint64
}

var (
	tbOnce       sync.Once
	tbNum, tbDen uint64
)

// machToNs converts mach absolute time units to nanoseconds.
func machToNs(v uint64) uint64 {
	tbOnce.Do(func() {
		var n, d C.uint32_t
		C.timebase(&n, &d)
		tbNum, tbDen = uint64(n), uint64(d)
		if tbDen == 0 {
			tbNum, tbDen = 1, 1
		}
	})
	return v / tbDen * tbNum + v%tbDen*tbNum/tbDen
}

func readRusage(pid int) (rusageV6, error) {
	var ri C.struct_rusage_info_v6
	if rc, err := C.read_v6(C.int(pid), &ri); rc != 0 {
		return rusageV6{}, fmt.Errorf("proc_pid_rusage(%d): %v", pid, err)
	}
	return rusageV6{
		UserNs:         machToNs(uint64(ri.ri_user_time)),
		SysNs:          machToNs(uint64(ri.ri_system_time)),
		PUserNs:        machToNs(uint64(ri.ri_user_ptime)),
		PSysNs:         machToNs(uint64(ri.ri_system_ptime)),
		Instructions:   uint64(ri.ri_instructions),
		Cycles:         uint64(ri.ri_cycles),
		PInstructions:  uint64(ri.ri_pinstructions),
		PCycles:        uint64(ri.ri_pcycles),
		EnergyNJ:       uint64(ri.ri_energy_nj),
		PEnergyNJ:      uint64(ri.ri_penergy_nj),
		PhysFootprintB: uint64(ri.ri_phys_footprint),
		PeakFootprintB: uint64(ri.ri_lifetime_max_phys_footprint),
		Pageins:        uint64(ri.ri_pageins),
		DiskReadB:      uint64(ri.ri_diskio_bytesread),
		DiskWriteB:     uint64(ri.ri_diskio_byteswritten),
		RunnableNs:     machToNs(uint64(ri.ri_runnable_time)),
	}, nil
}

func waitNoReap(pid int) error {
	if rc, err := C.wait_nowait(C.int(pid)); rc != 0 {
		return fmt.Errorf("waitid(%d): %v", pid, err)
	}
	return nil
}
