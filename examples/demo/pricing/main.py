# نمونه قیمت‌گذاری
import json, math as m
from .rules import discount as off
from . import tax
print(json.dumps(m.ceil(tax.apply(off(42)))))
