import re

from scheduling.capacity import CapacityError

MAX_AMOUNT = (1 << 63) - 1
CANONICAL_AMOUNT = re.compile(r"[1-9][0-9]{0,18}", re.ASCII)


def validate_amount(amount):
    if type(amount) is not int or not 1 <= amount <= MAX_AMOUNT:
        raise CapacityError("amount_out_of_range", 400)
    return amount


def parse_amount(value):
    if not isinstance(value, str) or not CANONICAL_AMOUNT.fullmatch(value):
        raise CapacityError("invalid_input", 400)
    return validate_amount(int(value))
