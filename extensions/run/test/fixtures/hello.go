package main

import (
	"fmt"
	"os"
)

func greet() string { return "hello from Go" }

func main() {
	fmt.Println(greet(), os.Args[1:])
}
