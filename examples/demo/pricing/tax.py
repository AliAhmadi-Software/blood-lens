import decimal
def apply(price):
    return decimal.Decimal(str(price)) * decimal.Decimal("1.2")
