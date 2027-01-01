package main
import (
    "fmt"
    app "example.org/shop/orders"
    _ "example.org/shop/audit"
)
// import "not-a-package"
func main() { fmt.Println(app.Total()) }
