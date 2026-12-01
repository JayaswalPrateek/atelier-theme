//go:build ignore

// burn spins the CPU on floating-point work for about 300 ms.
package main

import (
	"fmt"
	"math"
	"time"
)

func main() {
	end := time.Now().Add(300 * time.Millisecond)
	x := 0.0
	for time.Now().Before(end) {
		for i := 0; i < 10000; i++ {
			x += math.Sqrt(float64(i))
		}
	}
	buf := make([]byte, 32<<20)
	for i := range buf {
		buf[i] = byte(i)
	}
	fmt.Println(x > 0, buf[len(buf)-1])
}
