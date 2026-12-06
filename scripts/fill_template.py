"""Выгрузка страны по двум действующим шаблонам template_1 и template_3.

По умолчанию создаётся ZIP с двумя PPTX по три слайда.
"""
import argparse
import os
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('code', help='ISO-код страны')
    parser.add_argument('--out', help='выходной ZIP, либо PPTX при выборе одного шаблона')
    parser.add_argument('--template', choices=('both', '1', '3'), default='both')
    args = parser.parse_args()
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    command = ['node', os.path.join(root, 'scripts', 'export_pptx.cjs'), args.code,
               '--template', args.template]
    if args.out:
        command += ['--out', args.out]
    raise SystemExit(subprocess.call(command, cwd=root))


if __name__ == '__main__':
    main()
