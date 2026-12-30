/**
 * End-to-end tests of the `__complete` and `completions` sub-commands:
 * the words go through the real Commander.js parsing, like when bash calls the binary.
 */
import type { MockInstance } from 'vitest';
import { Option } from 'commander';
import { Command } from './command.js';
import { setupBash } from '../utils/setup.js';
import { cleanUpBash } from '../utils/cleanup.js';
import { generateBashTemplate } from '../utils/setup.js';

vi.mock('../utils/setup', async (importOriginal) => ({
    ...await importOriginal<typeof import('../utils/setup.js')>(),
    setupBash: vi.fn(),
}));
vi.mock('../utils/cleanup');

const createProgram = () => {
    const program = new Command();
    program.name('example').version('9.9.9').option('-g, --global');

    const hello = program
        .command('hello')
        .alias('hi')
        .option('-d, --debug')
        .action(() => { });

    hello
        .command('world')
        .option('--loud')
        .addOption(new Option('--type <type>').choices(['full', 'shallow']))
        .action(() => { });

    program
        .command('dyn')
        .autocomplete(() => ['a b', '$(touch /tmp/pwned)'])
        .action(() => { });

    return program;
};

describe('__complete sub-command', () => {
    let log: MockInstance;
    let stdout: MockInstance;
    let stderr: MockInstance;

    /**
     * Run `example __complete ...args` and return the printed suggestions
     */
    const complete = async (...args: string[]) => {
        await createProgram().parseAsync(['node', 'example', '__complete', ...args]);
        return log.mock.calls.flatMap(call => String(call[0]).split('\n'));
    };

    beforeEach(() => {
        vi.clearAllMocks();
        log = vi.spyOn(console, 'log').mockImplementation(() => { });
        stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
        stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
        vi.spyOn(process, 'exit').mockImplementation((code) => {
            throw new Error(`process.exit(${code}) called`);
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('suggests root commands and options', async () => {
        expect(await complete('--', 'example', '')).toEqual(['--global', '--version', '-V', '-g', 'completions', 'dyn', 'hello']);
    });

    it('still works when the words are not preceded by "--" (older bash scripts)', async () => {
        expect(await complete('example', 'hello', '')).toEqual(['--debug', '-d', 'world']);
    });

    it('goes down to nested sub-commands', async () => {
        expect(await complete('--', 'example', 'hello', 'world', '')).toEqual(['--loud', '--type']);
    });

    it('resolves sub-commands by alias', async () => {
        expect(await complete('--', 'example', 'hi', 'world', '--l')).toEqual(['--loud']);
    });

    it('suggests option choices of nested sub-commands', async () => {
        expect(await complete('--', 'example', 'hello', 'world', '--type', '')).toEqual(['full', 'shallow']);
    });

    it('does not suggest a root option already typed', async () => {
        expect(await complete('--', 'example', '-g', '')).toEqual(['--version', '-V', 'completions', 'dyn', 'hello']);
    });

    it.each([
        ['with "--"', ['--']],
        ['without "--"', []],
    ])('never interprets typed words as real options (%s)', async (_, prefix) => {
        expect(await complete(...prefix, 'example', 'hello', '--help', '')).toEqual(['--debug', '-d', 'world']);
        log.mockClear();
        expect(await complete(...prefix, 'example', '--version', '')).toEqual(['--global', '-g', 'completions', 'dyn', 'hello']);
        log.mockClear();
        expect(await complete(...prefix, 'example', '--setup', '')).toEqual(['--global', '--version', '-V', '-g', 'completions', 'dyn', 'hello']);
        log.mockClear();
        expect(await complete(...prefix, 'example', '--cleanup', '')).toEqual(['--global', '--version', '-V', '-g', 'completions', 'dyn', 'hello']);

        expect(stdout).not.toHaveBeenCalled();
        expect(setupBash).not.toHaveBeenCalled();
        expect(cleanUpBash).not.toHaveBeenCalled();
    });

    it('prints one suggestion per line, so suggestions can contain spaces', async () => {
        await complete('--', 'example', 'dyn', '');
        expect(log).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalledWith('$(touch /tmp/pwned)\na b');
    });

    it('prints nothing when there is no suggestion', async () => {
        expect(await complete('--', 'example', 'hello', 'world', 'zzz')).toEqual([]);
    });

    it('works with the synchronous parse()', async () => {
        createProgram().parse(['node', 'example', '__complete', '--', 'example', 'hello', '']);
        await new Promise(resolve => setImmediate(resolve));
        expect(log).toHaveBeenCalledWith('--debug\n-d\nworld');
    });

    it('still answers to the former `completion` name (scripts installed by older versions)', async () => {
        await createProgram().parseAsync(['node', 'example', 'completion', '--', 'example', 'hello', '']);
        expect(log).toHaveBeenCalledWith('--debug\n-d\nworld');
        log.mockClear();
        await createProgram().parseAsync(['node', 'example', 'completion', 'example', 'hello', '--help', '']);
        expect(log).toHaveBeenCalledWith('--debug\n-d\nworld');
        // bash calls it on every <TAB>: a deprecation message would garble the prompt
        expect(stderr).not.toHaveBeenCalled();
    });

    it('suggests the supported shells of the completions sub-command', async () => {
        expect(await complete('--', 'example', 'completions', '')).toEqual(['bash']);
    });

    describe('completions sub-command', () => {
        const script = generateBashTemplate('example').trim();

        it('prints the bash completion script, without writing anything on disk', async () => {
            await createProgram().parseAsync(['node', 'example', 'completions']);
            expect(log).toHaveBeenCalledTimes(1);
            expect(log).toHaveBeenCalledWith(script);
            expect(script).toContain('example __complete -- ');
            expect(setupBash).not.toHaveBeenCalled();
        });

        it('accepts the shell as argument', async () => {
            await createProgram().parseAsync(['node', 'example', 'completions', 'bash']);
            expect(log).toHaveBeenCalledWith(script);
        });

        it('rejects an unsupported shell', async () => {
            vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
            await expect(createProgram().parseAsync(['node', 'example', 'completions', 'fish']))
                .rejects.toThrow('process.exit(1) called');
            expect(log).not.toHaveBeenCalled();
        });

        it('is visible in the help', () => {
            const program = createProgram();
            program.parse(['node', 'example', 'hello']);
            expect(program.helpInformation()).toContain('completions [shell]');
            expect(program.helpInformation()).not.toContain('__complete');
        });

        it('can be renamed', async () => {
            const program = createProgram().completionsCommand('completion');
            await program.parseAsync(['node', 'example', 'completion']);
            expect(log).toHaveBeenCalledWith(script);
            expect(program.helpInformation()).toContain('completion [shell]');
            expect(program.helpInformation()).not.toContain('completions');
        });

        it('lets a sub-command of the program with the same name win', async () => {
            const action = vi.fn();
            const program = createProgram();
            program.command('completions').action(action);
            await program.parseAsync(['node', 'example', 'completions']);
            expect(action).toHaveBeenCalledTimes(1);
            expect(log).not.toHaveBeenCalled();

            const aliased = createProgram();
            aliased.command('other').alias('completions').action(action);
            await aliased.parseAsync(['node', 'example', 'completions']);
            expect(action).toHaveBeenCalledTimes(2);
        });
    });

    it('still runs setup and cleanup outside of completion', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => { });
        expect(() => createProgram().parse(['node', 'example', '--setup'])).toThrow('process.exit(0) called');
        expect(setupBash).toHaveBeenCalledWith('example');
        expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('--setup is deprecated'));
        expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('"example completions"'));
        expect(() => createProgram().parse(['node', 'example', '--cleanup'])).toThrow('process.exit(0) called');
        expect(cleanUpBash).toHaveBeenCalledWith('example');
        expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('--cleanup is deprecated'));
    });
});
