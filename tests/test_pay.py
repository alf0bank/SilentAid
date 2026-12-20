import base64
import unittest
from scripts.pay_testnet import parse_uri
ADDRESS="utest12r53eljnr7kev8ychw3ahzjgm6fwxm7fd8vfay7hn9uylj05x0pxxhze800h9dcgyr8hkc7kz3s2crnrhjcy2p90yfce2vl8mq667zw0"
MEMO=base64.urlsafe_b64encode(b"SA1:"+b"a"*32).decode().rstrip("=")
class TestPaymentURI(unittest.TestCase):
    def test_valid(self):
        a,n,m=parse_uri(f"zcash:{ADDRESS}?amount=0.00100000&memo={MEMO}")
        self.assertEqual(a,ADDRESS)
        self.assertEqual(str(n),"0.00100000")
        self.assertEqual(m,b"SA1:"+b"a"*32)
    def test_mainnet(self):
        with self.assertRaises(ValueError):parse_uri(f"zcash:u1abc?amount=1&memo={MEMO}")
    def test_duplicate_amount(self):
        with self.assertRaises(ValueError):parse_uri(f"zcash:{ADDRESS}?amount=1&amount=2&memo={MEMO}")
    def test_invalid_memo(self):
        with self.assertRaises(ValueError):parse_uri(f"zcash:{ADDRESS}?amount=1&memo=YQ")
    def test_upper_limit(self):
        with self.assertRaises(ValueError):parse_uri(f"zcash:{ADDRESS}?amount=11&memo={MEMO}")
    def test_zero(self):
        with self.assertRaises(ValueError):parse_uri(f"zcash:{ADDRESS}?amount=0&memo={MEMO}")
