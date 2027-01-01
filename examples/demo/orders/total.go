package orders
import "example.org/shop/audit"
func Total() int { audit.Log(); return 42 }
