import unittest

from extract import assemble, parse


class Clips(unittest.TestCase):
    def test_continuation(self):
        first = parse(
            """人|店员|白衬衣
场|0|夜 内 店|店员
0|△店员取下钥匙。
2-4|店员：请等一下。
""",
            0,
            4,
        )
        second = parse(
            """人|店员|衬衣
场|4|夜 内 店|店员
4|△门开了。
5-6|店员：请等一下。
6-7|店员（画外）：走吧。|未见正脸。
""",
            4,
            7,
        )
        output = assemble([first, second], 7, 3)
        self.assertEqual(output["script"].count("请等一下。"), 2)
        self.assertIn("00:00–00:07", output["script"])
        self.assertEqual(output["cast"].count("店员"), 1)
        self.assertIn("〔1〕3-1", output["notes"])
        self.assertIn("走吧。〔1〕", output["script"])

    def test_no_unverified_output(self):
        for event in ["0-1|店员：Hello there", "0-1|甲：欢迎。", "5|△开门。", ""]:
            with self.assertRaises(ValueError):
                parse("人|店员|白衬衣\n场|0|夜 内 店|店员\n" + event, 0, 3)

    def test_repeated_observation(self):
        one = parse("场|0|日 外 湖|无\n0|△水波荡开。\n0|△水波荡开。", 0, 2)
        self.assertEqual(assemble([one], 2, 2)["script"].count("水波荡开"), 1)
