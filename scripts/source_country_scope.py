"""Resolve optional country requirements without changing source coverage."""
from education_source import COUNTRY_CODES


def required_country_codes(required_codes=None, *, known_codes=COUNTRY_CODES):
    """None keeps the reader default; () accepts all available source rows."""
    if required_codes is None:
        return tuple(known_codes)
    if isinstance(required_codes, str):
        raise TypeError('required_codes must be a collection of ISO3 codes')
    codes = tuple(dict.fromkeys(str(code).upper() for code in required_codes))
    unknown = [code for code in codes if code not in known_codes]
    if unknown:
        raise ValueError('Unknown required countries: ' + ', '.join(unknown))
    return codes
