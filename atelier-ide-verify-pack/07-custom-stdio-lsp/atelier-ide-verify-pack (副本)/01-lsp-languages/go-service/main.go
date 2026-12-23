package main

import "fmt"

type ServiceInfo struct {
	Name    string
	Version string
}

func main() {
	info := ServiceInfo{Name: "atelier-verify", Version: "1.0.0"}
	fmt.Printf("%s v%s\n", info.Name, info.Version)
}
