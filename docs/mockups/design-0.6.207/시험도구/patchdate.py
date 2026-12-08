import datetime as _dt, os
_real_dt = _dt.datetime
SHIFT = _dt.timedelta(days=int(os.environ.get("TD_SHIFT", "-2")))
class FD(_dt.date):
    @classmethod
    def today(cls):
        t = (_real_dt.now() + SHIFT).date()
        return cls(t.year, t.month, t.day)
class FDT(_real_dt):
    @classmethod
    def now(cls, tz=None):
        t = _real_dt.now(tz) + SHIFT
        return cls(t.year, t.month, t.day, t.hour, t.minute, t.second, t.microsecond, t.tzinfo)
    @classmethod
    def today(cls):
        return cls.now()
_dt.date = FD
_dt.datetime = FDT
